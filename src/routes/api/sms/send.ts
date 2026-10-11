import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { sendViaProvider } from "@/lib/sms/providers.server";
import type { SmsProviderId } from "@/lib/sms/types";
import { userFacingError } from "@/lib/errors/user-facing";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, init: ResponseInit = {}) {
  return Response.json(body, {
    ...init,
    headers: { ...CORS_HEADERS, ...(init.headers ?? {}) },
  });
}

function optionsResponse() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function redactPhone(p: string): string {
  if (!p) return "***";
  return p.length <= 4 ? "***" : `***${p.slice(-4)}`;
}

export const Route = createFileRoute("/api/sms/send")({
  server: {
    handlers: {
      OPTIONS: async () => optionsResponse(),
      POST: async ({ request }) => {
        const { guardApiRequest } = await import("@/lib/security/api-security.server");
        const blocked = await guardApiRequest(request, {
          scope: "api.sms.send",
          limit: 30,
          windowSeconds: 60,
          blockSeconds: 300,
          maxBodyBytes: 32768,
          allowMissingOrigin: true,
          skipOriginCheck: false,
        });
        if (blocked) return blocked;
        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!supabaseUrl || !serviceKey) {
          return jsonResponse({ error: "Server configuration error" }, { status: 500 });
        }

        const authHeader = request.headers.get("Authorization");
        if (!authHeader?.startsWith("Bearer ")) {
          return jsonResponse({ error: "Unauthorized" }, { status: 401 });
        }
        const token = authHeader.slice("Bearer ".length).trim();
        const admin = createClient(supabaseUrl, serviceKey);
        const { data: userRes, error: authErr } = await admin.auth.getUser(token);
        if (authErr || !userRes?.user) {
          return jsonResponse({ error: "Unauthorized" }, { status: 401 });
        }
        const user = userRes.user;
        const { consumeRateLimit } = await import("@/lib/security/rate-limit.server");
        const userLimit = await consumeRateLimit({
          scope: "api.sms.send.user",
          limit: 10,
          windowSeconds: 60,
          blockSeconds: 300,
          identifier: user.id,
          request,
        });
        if (!userLimit.allowed) {
          return jsonResponse(
            { error: "Too many SMS requests", retry_after_seconds: userLimit.retryAfterSeconds },
            { status: 429, headers: { "Retry-After": String(userLimit.retryAfterSeconds) } },
          );
        }

        type Body = {
          to?: string;
          body?: string;
          saleId?: string | null;
          idempotencyKey?: string;
          test?: boolean;
        };
        let payload: Body;
        try {
          payload = (await request.json()) as Body;
        } catch {
          return jsonResponse({ error: "Invalid JSON body" }, { status: 400 });
        }

        const to = typeof payload?.to === "string" ? payload.to.trim() : "";
        const body = typeof payload?.body === "string" ? payload.body.trim() : "";
        if (!/^\+[1-9]\d{6,14}$/.test(to)) {
          return jsonResponse(
            { error: "Recipient phone must be in E.164 format" },
            { status: 400 },
          );
        }
        if (body.length < 1 || body.length > 1600) {
          return jsonResponse({ error: "Message body must be 1–1600 characters" }, { status: 400 });
        }

        // Resolve caller's store
        const { data: profile, error: profErr } = await admin
          .from("profiles")
          .select("store_id,status")
          .eq("id", user.id)
          .maybeSingle();
        if (profErr || !profile?.store_id) {
          return jsonResponse({ error: "No store linked to this account" }, { status: 400 });
        }
        if (profile.status !== "active") {
          return jsonResponse({ error: "This employee account is inactive." }, { status: 403 });
        }
        const storeId = profile.store_id as string;
        if (payload.test === true) {
          const { data: roles, error: roleError } = await admin.from("user_roles")
            .select("role").eq("user_id", user.id).eq("store_id", storeId);
          if (roleError || !roles?.some((row: { role: string }) => ["owner", "admin", "manager"].includes(row.role))) {
            return jsonResponse({ error: "Only an owner or manager can test SMS settings." }, { status: 403 });
          }
        } else {
          // The service-role sender must independently scope the sale; a client
          // cannot attach another merchant's sale to this store's SMS account.
          if (typeof payload.saleId !== "string" || !/^[0-9a-f-]{36}$/i.test(payload.saleId)) {
            return jsonResponse({ error: "A valid sale is required to send a text receipt." }, { status: 400 });
          }
          const { data: sale, error: saleError } = await admin.from("sales")
            .select("id").eq("id", payload.saleId).eq("store_id", storeId).maybeSingle();
          if (saleError) return jsonResponse({ error: "Could not verify this receipt. Try again." }, { status: 503 });
          if (!sale) return jsonResponse({ error: "Sale not found for this store." }, { status: 404 });
        }


        // SMS receipts are a Pro+ entitlement. Keep this check server-side so
        // a Starter merchant cannot bypass the UI and call the endpoint directly.
        try {
          const { assertStoreFeature } = await import("@/lib/billing/plan-entitlements.server");
          await assertStoreFeature({ supabase: admin, storeId, feature: "sms_receipts" });
        } catch (error) {
          return jsonResponse(
            { error: userFacingError(error, "Your current plan does not include text-message receipts.") },
            { status: 403 },
          );
        }

        // Idempotency short-circuit
        if (payload.idempotencyKey) {
          const { data: existing } = await admin
            .from("sms_send_log")
            .select("id,status,provider_message_id")
            .eq("store_id", storeId)
            .eq("idempotency_key", payload.idempotencyKey)
            .maybeSingle();
          if (existing && existing.status === "sent") {
            return jsonResponse({
              success: true,
              alreadySent: true,
              providerMessageId: existing.provider_message_id,
            });
          }
        }

        // Platform credentials are server-only. Legacy store configuration is a
        // compatibility fallback so existing merchants keep SMS receipts working.
        const { data: platformConfig, error: platformError } = await (admin.from as any)("platform_sms_settings")
          .select("provider,credentials,sender_id,enabled")
          .eq("id", "global").maybeSingle();
        // During a staged rollout this table may not exist until migration is applied.
        if (platformError && !["42P01", "PGRST205"].includes(String(platformError.code))) {
          return jsonResponse({ error: "SMS service is temporarily unavailable." }, { status: 503 });
        }
        const { data: storeConfig } = await admin
          .from("sms_settings")
          .select("provider, credentials, sender_id, enabled")
          .eq("store_id", storeId)
          .maybeSingle();
        const settings = platformConfig ?? storeConfig;
        if (!settings || !settings.enabled) {
          return jsonResponse({ error: "SMS receipts are not currently available. Contact SEZA Support." }, { status: 400 });
        }
        const provider = settings.provider as SmsProviderId;
        const result = await sendViaProvider(provider, {
          to,
          body,
          credentials: (settings.credentials ?? {}) as any,
          senderId: settings.sender_id,
        });

        await admin.from("sms_send_log").insert({
          store_id: storeId,
          sale_id: payload.saleId ?? null,
          sent_by: user.id,
          provider,
          recipient_phone: to,
          status: result.ok ? "sent" : "failed",
          provider_message_id: result.ok ? (result.providerMessageId ?? null) : null,
          provider_response: (result as any).raw ?? null,
          error_message: result.ok ? null : result.error,
          message_body: body,
          idempotency_key: payload.idempotencyKey ?? null,
        });


        if (!result.ok) {
          console.warn("SMS send failed", {
            provider,
            to: redactPhone(to),
            error: result.error,
          });
          return jsonResponse({ error: userFacingError(result.error, "The text message could not be sent. Please try again.") }, { status: 502 });
        }

        return jsonResponse({
          success: true,
          providerMessageId: result.providerMessageId,
        });
      },
    },
  },
});
