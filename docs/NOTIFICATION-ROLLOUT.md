# Notification rollout and verification

This change separates three workflows that must not be treated as one SMS setting.

## Transactional notifications

- Admin support alert preferences are stored in `admin_staff_profiles`. Existing explicitly saved email/event preferences can be recovered from the audit log. SMS is never enabled by migration.
- External alert attempts are recorded privately before a provider request. Active support-authorized staff only, explicit event and channel opt-in, confirmed account email/phone only. The alert includes the case link, not the merchant conversation.
- Alerts are limited to one per recipient/case/channel over five minutes, and globally to 20 SMS or 60 emails per rolling day. In-app support remains available for every message. An ambiguous provider response is not retried automatically.
- Receipt texts use a server-verified completed sale from the caller's store. Provider acceptance is **not** delivery confirmation. Idempotency is reserved in the database before a provider call; never manually clear a pending/uncertain reservation until the provider's log confirms no message was accepted.
- Platform SMS status reflects actual server-only provider settings, not merely environment variable presence.

## Deployment checklist

1. Review the staff-notification and SMS log migrations independently. Verify no duplicate non-null SMS keys before creating the unique index. Apply approved migrations only.
2. Run the full regression suite, typecheck, lint, security and production checks; open a draft PR and wait for CI. Do not deploy an Android artifact when deploying the hosted website.
3. After a separately approved website deployment, verify Admin preference save/reload and Platform Health. Test a support alert to a consenting verified staff inbox using an isolated test case; verify the actual inbox and attempt state, not only a toast.
4. For SMS, configure an authorized Twilio account, verified sender number and credentials through Admin settings. Check carrier registration/verification for the target countries. Confirm the authorized recipient number; send one explicit test, confirm delivery in the provider log and on that phone. Never publish keys or include them in a PR.
5. Verify one authorized completed test sale receipt, then a retry of the same receipt. Ensure the retry does not make another paid submission. Confirm provider status and arrival; test offline/native compatibility separately.

## Login verification (separate, not enabled by this change)

Phone MFA is a hosted Supabase Auth add-on; the app's transactional SMS settings cannot enable login OTP. Decide whether to use the phone MFA add-on or native authenticator-app TOTP before implementation. See [Supabase phone MFA](https://supabase.com/docs/guides/auth/auth-mfa/phone) and [phone MFA usage/pricing](https://supabase.com/docs/guides/platform/manage-your-usage/advanced-mfa-phone).

- Pilot in staging with a platform-only account. Retain password, passkey, OAuth and recovery paths; never use an unverified business phone as an authentication factor.
- Implement native enroll/challenge/verify, expiry/replay/resend handling and a protected deep-link challenge route, then enforce AAL2 server-side and in restrictive RLS for enrolled protected identities. UI-only MFA is not security.
- Test password reset, session reload, role removal, direct API/REST bypass, factor cancellation/removal, wrong/expired/replayed codes, provider/network outage, recovery, and existing owner/admin/native POS identity isolation. Do not enforce a new factor on an existing shared POS identity without staging and recovery verification.
