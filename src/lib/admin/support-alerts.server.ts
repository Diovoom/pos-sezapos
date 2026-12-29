import { EmailProviderError, sendSezaEmail } from "@/lib/email/provider.server";
import { supportFrom } from "@/lib/support-email.server";
import { sendViaProvider } from "@/lib/sms/providers.server";
import { readPlatformSmsConfig } from "@/lib/sms/platform-config.server";

type SupportAlert = {
  ticketId: string;
  eventId: string;
  ticketNumber?: number | null;
  kind: "urgent_case" | "live_chat";
};
type Channel = "email" | "sms";
type Outcome = "accepted" | "failed" | "delivery_unknown" | "not_configured";

const SUPPORT_ROLES = ["super_admin", "operations_admin", "support_admin"];

function optedIn(preferences: unknown, key: string) {
  return !!preferences && typeof preferences === "object" && (preferences as Record<string, unknown>)[key] === true;
}

/**
 * External notification delivery is independent of the committed support note.
 * Reserve before sending, never retry an ambiguous provider response, and do
 * not copy merchant messages or phone numbers into outbound alerts or logs.
 */
export async function notifyAdminSupportBestEffort(admin: any, event: SupportAlert) {
  try {
    const { data: roles, error: roleError } = await admin.from("user_roles")
      .select("user_id").in("role", SUPPORT_ROLES);
    if (roleError) throw roleError;
    const ids = [...new Set<string>((roles ?? []).map((row: any) => row.user_id))];
    if (!ids.length) return;

    const { data: staff, error: staffError } = await admin.from("admin_staff_profiles")
      .select("user_id,phone,notification_preferences").in("user_id", ids)
      .eq("employment_status", "active").limit(50);
    if (staffError) throw staffError;

    const eventPreference = event.kind === "urgent_case" ? "urgent_cases" : "live_chat";
    const label = event.ticketNumber ? `#${event.ticketNumber}` : event.ticketId.slice(0, 8);
    const title = event.kind === "urgent_case" ? "Urgent support case" : "New support message";
    const url = `https://admin.sezapos.com/admin/support/${encodeURIComponent(event.ticketId)}`;
    const body = `SEZA: ${title} ${label}. Open ${url}`;

    await Promise.allSettled((staff ?? []).filter((member: any) =>
      optedIn(member.notification_preferences, eventPreference)).map(async (member: any) => {
      const channels = (["email", "sms"] as const).filter(channel => optedIn(member.notification_preferences, channel));
      if (!channels.length) return;
      const { data: identity, error: identityError } = await admin.auth.admin.getUserById(member.user_id);
      const user = identity?.user;
      if (identityError || !user) return;
      await Promise.allSettled(channels.map(async (channel: Channel) => {
        const reservation = await admin.rpc("claim_admin_support_alert", {
          p_recipient_id: member.user_id,
          p_ticket_id: event.ticketId,
          p_event_id: event.eventId,
          p_event_kind: event.kind,
          p_channel: channel,
        });
        if (reservation.error) {
          console.warn("[admin-alert] reservation unavailable", { channel });
          return;
        }
        const id = reservation.data;
        if (typeof id !== "string" || !id) return; // duplicate, throttled or no longer eligible

        let outcome: Outcome = "not_configured";
        let messageId: string | null = null;
        try {
          if (channel === "email" && user.email && user.email_confirmed_at && process.env.RESEND_API_KEY) {
            const sent = await sendSezaEmail({
              to: user.email, from: supportFrom(), subject: `[SEZA Admin] ${title} ${label}`,
              text: body, idempotencyKey: `admin-alert-${id}`, timeoutMs: 8000,
            });
            messageId = sent.id || null;
            outcome = messageId ? "accepted" : "delivery_unknown";
          } else if (channel === "sms" && user.phone_confirmed_at && typeof user.phone === "string") {
            const verifiedPhone = user.phone.startsWith("+") ? user.phone : `+${user.phone}`;
            // A saved contact number alone is not proof it belongs to this staff member.
            if (/^\+[1-9]\d{6,14}$/.test(verifiedPhone) && member.phone === verifiedPhone) {
              const { status, settings: config } = await readPlatformSmsConfig(admin);
              if (status === "unavailable" || status === "invalid") {
                outcome = "failed";
              } else if (status === "configured" && config) {
                const sent = await sendViaProvider("twilio", {
                  to: verifiedPhone, body, credentials: config.credentials,
                  senderId: config.sender_id,
                });
                messageId = sent.ok ? sent.providerMessageId ?? null : null;
                outcome = sent.ok
                  ? (messageId ? "accepted" : "delivery_unknown")
                  : ("deliveryUnknown" in sent && sent.deliveryUnknown === true ? "delivery_unknown" : "failed");
              }
            }
          }
        } catch (error) {
          // A provider may have accepted a message even if the response was lost.
          // Do not retry automatically. The support case is still visible in Admin.
          outcome = error instanceof EmailProviderError && error.status >= 400 && error.status < 500
            ? "failed" : "delivery_unknown";
        }
        const { error: logError } = await admin.from("admin_notification_deliveries")
          .update({ status: outcome, provider_message_id: messageId, updated_at: new Date().toISOString() })
          .eq("id", id);
        if (logError) console.warn("[admin-alert] attempt status unavailable", { channel });
      }));
    }));
  } catch {
    console.warn("[admin-alert] notification service unavailable");
  }
}
