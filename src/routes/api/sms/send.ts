import { createFileRoute } from "@tanstack/react-router";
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
        const authHeader = request.headers.get("Authorization");
        if (!authHeader?.startsWith("Bearer ")) {
          return jsonResponse({ error: "Unauthorized" }, { status: 401 });
        }
        const token = authHeader.slice("Bearer ".length).trim();
        const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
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
        const requestedBody = typeof payload?.body === "string" ? payload.body.trim() : "";
        if (!/^\+[1-9]\d{6,14}$/.test(to)) {
          return jsonResponse(
            { error: "Recipient phone must be in E.164 format" },
            { status: 400 },
          );
        }
        if (requestedBody.length < 1 || requestedBody.length > 1600) {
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
        let saleId: string | null = null;
        let body = "SEZA POS: This is a test text from your store's SMS settings.";
        if (payload.test === true) {
          const { data: roles, error: roleError } = await admin
            .from("user_roles")
            .select("role")
            .eq("user_id", user.id)
            .eq("store_id", storeId);
          if (
            roleError ||
            !roles?.some((row: { role: string }) =>
              ["owner", "admin", "manager"].includes(row.role),
            )
          ) {
            return jsonResponse(
              { error: "Only an owner or manager can test SMS settings." },
              { status: 403 },
            );
          }
        } else {
          // The service-role sender must independently scope the sale; a client
          // cannot attach another merchant's sale to this store's SMS account.
          if (
            typeof payload.saleId !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.saleId)
          ) {
            return jsonResponse(
              { error: "A valid sale is required to send a text receipt." },
              { status: 400 },
            );
          }
          const { data: sale, error: saleError } = await admin
            .from("sales")
            .select("id,status,receipt_number,total,final_amount_charged,payment_method,created_at")
            .eq("id", payload.saleId)
            .eq("store_id", storeId)
            .maybeSingle();
          if (saleError)
            return jsonResponse(
              { error: "Could not verify this receipt. Try again." },
              { status: 503 },
            );
          if (!sale)
            return jsonResponse({ error: "Sale not found for this store." }, { status: 404 });
          if (sale.status !== "completed")
            return jsonResponse(
              { error: "Only completed sales can send a text receipt." },
              { status: 409 },
            );
          const { data: store, error: storeError } = await admin
            .from("stores")
            .select("name,currency")
            .eq("id", storeId)
            .maybeSingle();
          if (storeError || !store)
            return jsonResponse(
              { error: "Could not verify this receipt. Try again." },
              { status: 503 },
            );
          const total = Number(sale.final_amount_charged ?? sale.total);
          if (!Number.isFinite(total))
            return jsonResponse({ error: "Could not verify the receipt total." }, { status: 503 });
          let formattedTotal: string;
          try {
            formattedTotal = new Intl.NumberFormat("en-US", {
              style: "currency",
              currency: store.currency || "USD",
            }).format(total);
          } catch {
            return jsonResponse(
              { error: "Could not verify the receipt currency." },
              { status: 503 },
            );
          }
          // Only verified sale data and the canonical receipt URL leave SEZA.
          // Do not let a caller substitute an arbitrary SMS body or link.
          saleId = sale.id;
          body = [
            `Thank you for shopping at ${(store.name || "our store").replace(/\s+/g, " ").slice(0, 160)}!`,
            `Receipt #: ${sale.receipt_number ?? sale.id.slice(0, 8).toUpperCase()}`,
            `Total Paid: ${formattedTotal}`,
            `Payment: ${String(sale.payment_method).replace(/_/g, " ").toUpperCase()}`,
            `Date: ${String(sale.created_at).slice(0, 10)}`,
            "",
            `View your receipt: https://sezapos.com/r/${sale.id}`,
          ].join("\n");
        }

        // SMS receipts are a Pro+ entitlement. Keep this check server-side so
        // a Starter merchant cannot bypass the UI and call the endpoint directly.
        try {
          const { assertStoreFeature } = await import("@/lib/billing/plan-entitlements.server");
          await assertStoreFeature({ supabase: admin, storeId, feature: "sms_receipts" });
        } catch (error) {
          return jsonResponse(
            {
              error: userFacingError(
                error,
                "Your current plan does not include text-message receipts.",
              ),
            },
            { status: 403 },
          );
        }

        const { readPlatformSmsConfig } = await import("@/lib/sms/platform-config.server");
        const { status, settings: platformConfig } = await readPlatformSmsConfig(admin);
        if (status === "unavailable" || status === "invalid") {
          return jsonResponse(
            { error: "SMS service is temporarily unavailable. Contact SEZA Support." },
            { status: 503 },
          );
        }
        // Retain legacy tenant configuration if a platform row does not exist.
        // A deliberately disabled platform row must not fall back and send.
        const legacy = platformConfig
          ? { data: null, error: null }
          : await admin
              .from("sms_settings")
              .select("provider,credentials,sender_id,enabled")
              .eq("store_id", storeId)
              .maybeSingle();
        if (legacy.error)
          return jsonResponse(
            { error: "SMS service is temporarily unavailable." },
            { status: 503 },
          );
        const storeConfig = legacy.data;
        const settings = platformConfig ?? storeConfig;
        if (!settings || !settings.enabled) {
          return jsonResponse(
            { error: "SMS receipts are not currently available. Contact SEZA Support." },
            { status: 503 },
          );
        }
        const provider = settings.provider as SmsProviderId;

        // Receipts use a server-derived key matching the historic POS key.
        // Test sends use a caller-generated random key (legacy clients can omit).
        // Claim the unique row BEFORE making an external, chargeable request.
        const testKey =
          typeof payload.idempotencyKey === "string" &&
          /^[a-zA-Z0-9_-]{1,100}$/.test(payload.idempotencyKey)
            ? payload.idempotencyKey
            : crypto.randomUUID();
        const idempotencyKey = saleId ? `receipt-${saleId}-${to}` : `sms-test-${testKey}`;
        const pending = {
          store_id: storeId,
          sale_id: saleId,
          sent_by: user.id,
          provider,
          recipient_phone: to,
          status: "pending",
          message_body: body,
          idempotency_key: idempotencyKey,
        };
        const uncertain = () =>
          jsonResponse(
            {
              error:
                "Delivery could not be confirmed. Check the provider log before retrying this receipt.",
            },
            { status: 409 },
          );
        const acceptedResponse = (messageId: string, alreadySent = false) =>
          jsonResponse({
            success: true,
            deliveryStatus: "accepted",
            alreadySent,
            providerMessageId: messageId,
          });
        const { data: claimed, error: claimError } = await admin
          .from("sms_send_log")
          .insert(pending)
          .select("id")
          .single();
        let logId = claimed?.id;
        if (claimError?.code === "23505") {
          const { data: existing, error: readError } = await admin
            .from("sms_send_log")
            .select("id,status,provider_message_id,recipient_phone,sale_id")
            .eq("store_id", storeId)
            .eq("idempotency_key", idempotencyKey)
            .maybeSingle();
          if (
            readError ||
            !existing ||
            existing.recipient_phone !== to ||
            existing.sale_id !== saleId
          )
            return uncertain();
          if (existing.status === "sent" && existing.provider_message_id) {
            return acceptedResponse(existing.provider_message_id, true);
          }
          // Retry only a definitive rejection recorded by this version; old
          // "failed" rows may represent lost acknowledgments from the provider.
          // The status predicate makes competing retries mutually exclusive.
          if (existing.status !== "rejected") return uncertain();
          const retry = await admin
            .from("sms_send_log")
            .update({
              ...pending,
              error_message: null,
              provider_message_id: null,
              provider_response: null,
            })
            .eq("id", existing.id)
            .eq("store_id", storeId)
            .eq("status", "rejected")
            .select("id")
            .maybeSingle();
          if (retry.error || !retry.data?.id) return uncertain();
          logId = retry.data.id;
        } else if (claimError || !logId) {
          return jsonResponse(
            { error: "Could not record this SMS request. No message was sent." },
            { status: 503 },
          );
        }

        // Paid dispatch budget is durable and fail-closed. Existing accepted
        // receipts returned above without consuming another allowance. Bound
        // each sale and each store's test sends, never total store volume.
        const scope = saleId ? "api.sms.receipt.sale" : "api.sms.test.store";
        const hash = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(`${scope}:${storeId}:${saleId ?? "test"}`),
        );
        const bucketKey = Array.from(new Uint8Array(hash), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        let budget: "allowed" | "limited" | "unavailable" = "unavailable";
        try {
          const limit = await admin.rpc("consume_api_rate_limit", {
            p_key_hash: bucketKey,
            p_scope: scope,
            p_limit: 3,
            p_window_seconds: 86400,
            p_block_seconds: 0,
          });
          const row = Array.isArray(limit.data) ? limit.data[0] : limit.data;
          if (!limit.error && typeof row?.allowed === "boolean")
            budget = row.allowed ? "allowed" : "limited";
        } catch {
          // Never send if the durable budget cannot be reserved.
        }
        if (budget !== "allowed") {
          const note =
            budget === "limited"
              ? "SMS limit reached (3 sends per sale or store test per 24 hours)."
              : "Could not verify SMS limit. No message was sent.";
          const released = await admin
            .from("sms_send_log")
            .update({ status: "rejected", error_message: note })
            .eq("id", logId)
            .eq("store_id", storeId)
            .eq("status", "pending")
            .select("id")
            .maybeSingle();
          if (released.error || !released.data?.id) return uncertain();
          return jsonResponse({ error: note }, { status: budget === "limited" ? 429 : 503 });
        }

        let result: Awaited<ReturnType<typeof sendViaProvider>>;
        try {
          result = await sendViaProvider(provider, {
            to,
            body,
            credentials: (settings.credentials ?? {}) as any,
            senderId: settings.sender_id,
          });
        } catch {
          result = {
            ok: false,
            error: "Text delivery could not be confirmed.",
            deliveryUnknown: true,
          };
        }
        const final = await admin
          .from("sms_send_log")
          .update({
            status: result.ok ? "sent" : result.deliveryUnknown ? "unknown" : "rejected",
            provider_message_id: result.ok ? result.providerMessageId : null,
            error_message: result.ok ? null : result.error,
            // Provider bodies may include recipient information and secrets; never persist them.
            provider_response: null,
          })
          .eq("id", logId)
          .eq("store_id", storeId)
          .eq("status", "pending")
          .select("id")
          .maybeSingle();
        if (final.error || !final.data?.id) return uncertain();
        if (!result.ok) {
          if (result.deliveryUnknown) return uncertain();
          return jsonResponse(
            {
              error: userFacingError(
                result.error,
                "The text message could not be sent. Please try again.",
              ),
            },
            { status: 502 },
          );
        }
        return acceptedResponse(result.providerMessageId);
      },
    },
  },
});
