import type { SmsCredentials, SmsProviderId, SmsSendResult } from "./types";

export type SendArgs = {
  to: string;
  body: string;
  credentials: SmsCredentials;
  senderId?: string | null;
};

const TIMEOUT_MS = 12_000;
const E164 = /^\+[1-9]\d{6,14}$/;

function basicAuth(username: string, password: string) {
  return `Basic ${btoa(`${username}:${password}`)}`;
}

async function readJson(res: Response) {
  return res.json().catch(() => ({}));
}

function unavailable(): SmsSendResult {
  // A timeout or transport error is ambiguous: the provider may have accepted
  // the message. Do not automatically submit it again.
  return {
    ok: false,
    error: "Text delivery could not be confirmed. Check the provider log before retrying.",
    deliveryUnknown: true,
  };
}

function accepted(id: unknown): SmsSendResult {
  return typeof id === "string" && id.length > 0 && id.length <= 200
    ? { ok: true, providerMessageId: id }
    : unavailable();
}

function rejected(provider: string, res: Response, code?: unknown): SmsSendResult {
  if (res.status >= 500 || [408, 409].includes(res.status)) return unavailable();
  // Third-party messages/raw responses can contain credentials, phone numbers,
  // message content or URLs. Expose only a bounded numeric diagnostic code.
  const safeCode =
    typeof code === "number" && Number.isSafeInteger(code)
      ? ` (code ${code})`
      : typeof code === "string" && /^\d{1,8}$/.test(code)
        ? ` (code ${code})`
        : "";
  return {
    ok: false,
    error: `${provider} rejected the message${safeCode}. Check the provider settings.`,
  };
}

async function sendTwilio({ to, body, credentials, senderId }: SendArgs): Promise<SmsSendResult> {
  const sid = credentials.account_sid?.trim();
  const token = credentials.auth_token?.trim();
  // A configured verified numeric sender must take precedence over a display
  // name. Alphanumeric sender IDs are unsupported in US/Canada.
  const from = (credentials.from_number || senderId || "").trim();
  if (!sid || !/^AC[a-f0-9]{32}$/i.test(sid) || !token)
    return {
      ok: false,
      error: "Twilio credentials missing or invalid. Check the provider settings.",
    };
  if (!E164.test(from) && (to.startsWith("+1") || !/^[a-zA-Z0-9 ]{1,11}$/.test(from)))
    return { ok: false, error: "A valid Twilio sending phone number is required." };

  try {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: basicAuth(sid, token),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: to, From: from, Body: body }).toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    const json: any = await readJson(res);
    if (!res.ok) return rejected("Twilio", res, json?.code);
    if (["failed", "undelivered", "canceled"].includes(String(json?.status))) {
      return rejected("Twilio", res, json?.error_code);
    }
    if (
      typeof json?.sid !== "string" ||
      !/^SM[a-f0-9]{32}$/i.test(json.sid) ||
      !["accepted", "queued", "sending", "sent", "delivered"].includes(String(json?.status))
    ) {
      return unavailable();
    }
    return accepted(json.sid);
  } catch {
    return unavailable();
  }
}

async function sendVonage({ to, body, credentials, senderId }: SendArgs): Promise<SmsSendResult> {
  const apiKey = credentials.api_key?.trim();
  const apiSecret = credentials.api_secret?.trim();
  const from = (senderId || credentials.from_number || "SEZA POS").trim();
  if (!apiKey || !apiSecret)
    return { ok: false, error: "Vonage credentials missing. Check the provider settings." };

  try {
    const res = await fetch("https://rest.nexmo.com/sms/json", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        api_key: apiKey,
        api_secret: apiSecret,
        to,
        from,
        text: body,
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json: any = await readJson(res);
    const message = json?.messages?.[0];
    if (!res.ok) return rejected("Vonage", res);
    if (!message || typeof message.status !== "string") return unavailable();
    if (message.status !== "0") return rejected("Vonage", res, message.status);
    return accepted(message["message-id"]);
  } catch {
    return unavailable();
  }
}

async function sendMessageBird({
  to,
  body,
  credentials,
  senderId,
}: SendArgs): Promise<SmsSendResult> {
  const accessKey = credentials.api_key?.trim();
  const originator = (senderId || credentials.from_number || "SEZA POS").trim();
  if (!accessKey)
    return { ok: false, error: "MessageBird credentials missing. Check the provider settings." };

  try {
    const res = await fetch("https://rest.messagebird.com/messages", {
      method: "POST",
      headers: {
        Authorization: `AccessKey ${accessKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ originator, recipients: to, body }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json: any = await readJson(res);
    return res.ok ? accepted(json?.id) : rejected("MessageBird", res, json?.errors?.[0]?.code);
  } catch {
    return unavailable();
  }
}

async function sendPlivo({ to, body, credentials, senderId }: SendArgs): Promise<SmsSendResult> {
  const authId = (credentials.auth_id || credentials.api_key)?.trim();
  const authToken = (credentials.auth_token || credentials.api_secret)?.trim();
  const src = (senderId || credentials.from_number || "").trim();
  if (!authId || !authToken || !src)
    return {
      ok: false,
      error: "Plivo credentials or sender missing. Check the provider settings.",
    };

  try {
    const res = await fetch(
      `https://api.plivo.com/v1/Account/${encodeURIComponent(authId)}/Message/`,
      {
        method: "POST",
        headers: {
          Authorization: basicAuth(authId, authToken),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ src, dst: to, text: body }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    const json: any = await readJson(res);
    return res.ok ? accepted(json?.message_uuid?.[0]) : rejected("Plivo", res, json?.code);
  } catch {
    return unavailable();
  }
}

export async function sendViaProvider(
  provider: SmsProviderId,
  args: SendArgs,
): Promise<SmsSendResult> {
  switch (provider) {
    case "twilio":
      return sendTwilio(args);
    case "vonage":
      return sendVonage(args);
    case "messagebird":
      return sendMessageBird(args);
    case "plivo":
      return sendPlivo(args);
    default:
      return { ok: false, error: "SMS provider is not supported." };
  }
}
