import type { SmsCredentials, SmsProviderId } from "./types";

export type PlatformSmsSettings = {
  provider: SmsProviderId;
  credentials: SmsCredentials;
  sender_id: string | null;
  enabled: boolean;
};

export type PlatformSmsStatus =
  "configured" | "not_configured" | "disabled" | "invalid" | "unavailable";

export function platformSmsStatus(settings: PlatformSmsSettings | null): PlatformSmsStatus {
  if (!settings) return "not_configured";
  if (settings.enabled !== true) return "disabled";
  const credentials = settings.credentials;
  if (
    settings.provider !== "twilio" ||
    typeof credentials?.account_sid !== "string" ||
    !/^AC[a-f0-9]{32}$/i.test(credentials.account_sid.trim()) ||
    typeof credentials.auth_token !== "string" ||
    !credentials.auth_token.trim() ||
    credentials.auth_token.length > 200 ||
    typeof credentials.from_number !== "string" ||
    !/^\+[1-9]\d{6,14}$/.test(credentials.from_number.trim())
  )
    return "invalid";
  // This is a configuration check, not proof of provider acceptance or delivery.
  return "configured";
}

export async function readPlatformSmsConfig(admin: any): Promise<{
  status: PlatformSmsStatus;
  settings: PlatformSmsSettings | null;
}> {
  try {
    const { data, error } = await admin
      .from("platform_sms_settings")
      .select("provider,credentials,sender_id,enabled")
      .eq("id", "global")
      .maybeSingle();
    if (error) {
      return {
        status: ["42P01", "PGRST205"].includes(String(error.code))
          ? "not_configured"
          : "unavailable",
        settings: null,
      };
    }
    const settings = (data ?? null) as PlatformSmsSettings | null;
    return { status: platformSmsStatus(settings), settings };
  } catch {
    return { status: "unavailable", settings: null };
  }
}
