import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  adminGetSmsProvider,
  adminSaveSmsProvider,
  adminSmsTestEligibility,
  adminSendSmsTest,
} from "@/lib/admin/company-admin.functions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export function PlatformSmsSettingsPanel() {
  const load = useServerFn(adminGetSmsProvider);
  const save = useServerFn(adminSaveSmsProvider);
  const testEligibility = useServerFn(adminSmsTestEligibility);
  const testSend = useServerFn(adminSendSmsTest);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["platform_sms_config"], queryFn: () => load(), retry: false });
  const eligibility = useQuery({
    queryKey: ["platform_sms_test_eligibility"],
    queryFn: () => testEligibility(),
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const testInFlight = useRef(false);
  const [enabled, setEnabled] = useState(false);
  const [accountSid, setAccountSid] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [fromNumber, setFromNumber] = useState("");
  const [senderId, setSenderId] = useState("");
  const [defaultCountry, setDefaultCountry] = useState("US");
  useEffect(() => {
    if (!q.data) return;
    setEnabled(q.data.enabled);
    setFromNumber(q.data.fromNumber);
    setSenderId(q.data.senderId);
    setDefaultCountry(q.data.defaultCountry);
    // Never preload secrets or leak existing Twilio credentials into React state.
    setAccountSid("");
    setAuthToken("");
  }, [q.data]);
  const submit = async () => {
    setBusy(true);
    try {
      await save({
        data: {
          provider: "twilio",
          accountSid,
          authToken,
          fromNumber,
          senderId,
          defaultCountry,
          enabled,
        },
      });
      setAccountSid("");
      setAuthToken("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["platform_sms_config"] }),
        qc.invalidateQueries({ queryKey: ["platform_sms_test_eligibility"] }),
      ]);
      toast.success("SEZA SMS settings saved");
    } catch {
      toast.error("Unable to save SMS settings. Please verify the credentials.");
    } finally {
      setBusy(false);
    }
  };
  const hasUnsavedChanges =
    !q.data ||
    Boolean(accountSid || authToken) ||
    enabled !== q.data.enabled ||
    fromNumber !== q.data.fromNumber ||
    senderId !== q.data.senderId ||
    defaultCountry !== q.data.defaultCountry;
  const sendTest = async () => {
    if (testInFlight.current || !eligibility.data?.eligible || hasUnsavedChanges) return;
    testInFlight.current = true;
    setTestBusy(true);
    try {
      const result = await testSend();
      if (result.status === "accepted") {
        toast.success("Test SMS accepted by Twilio. Check your verified phone for delivery.");
      } else if (result.status === "failed") {
        toast.error("Twilio rejected this test. Check the provider settings.");
      } else {
        toast.error(
          "Unable to confirm test delivery. Check your Twilio messaging log before retrying.",
        );
      }
    } catch {
      // Only expose fixed UI guidance, not arbitrary provider/server responses.
      toast.error(
        "Unable to send test SMS. Check verified phone, saved settings, and the 3-per-day limit.",
      );
    } finally {
      testInFlight.current = false;
      setTestBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>SMS receipts</CardTitle>
        <CardDescription>
          SEZA platform configuration. Merchant owners and managers cannot access provider
          credentials.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isLoading && <p className="text-sm">Loading SMS settings…</p>}
        {q.isError && (
          <p role="alert" className="text-sm text-destructive">
            Could not load SMS settings. Check the database migration and Admin access.
          </p>
        )}
        {q.data && (
          <>
            <p className="text-sm text-muted-foreground">
              {q.data.enabled &&
              q.data.credentialsConfigured &&
              /^\+[1-9]\d{6,14}$/.test(q.data.fromNumber)
                ? "Twilio settings saved and enabled. Delivery has not been verified."
                : q.data.credentialsConfigured
                  ? "Twilio credentials saved; sending disabled or incomplete."
                  : "Twilio is not yet configured."}
            </p>
            <p className="text-xs text-muted-foreground">
              Use an SMS-capable, carrier-verified Twilio number. Saving settings does not send a
              message or confirm delivery.
            </p>
            <div className="space-y-1">
              <Label>Account SID (leave blank to keep existing)</Label>
              <Input
                autoComplete="off"
                value={accountSid}
                onChange={(e) => setAccountSid(e.target.value)}
                placeholder="AC…"
              />
            </div>
            <div className="space-y-1">
              <Label>Auth token (leave blank to keep existing)</Label>
              <Input
                type="password"
                autoComplete="new-password"
                value={authToken}
                onChange={(e) => setAuthToken(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Sending phone number</Label>
              <Input
                value={fromNumber}
                onChange={(e) => setFromNumber(e.target.value)}
                placeholder="+15551234567"
              />
            </div>
            <div className="space-y-1">
              <Label>Sender label (optional; verified phone is used for delivery)</Label>
              <Input value={senderId} onChange={(e) => setSenderId(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Default country</Label>
              <Input
                maxLength={2}
                value={defaultCountry}
                onChange={(e) => setDefaultCountry(e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between">
              <Label>Enable platform SMS sending</Label>
              <Switch checked={enabled} onCheckedChange={setEnabled} />
            </div>
            <Button onClick={submit} disabled={busy || testBusy}>
              {busy ? "Saving…" : "Save SMS provider"}
            </Button>
            <div className="border-t pt-3 space-y-2">
              <p className="text-xs text-muted-foreground">
                {eligibility.isError
                  ? "Could not verify test eligibility. Reload this page to try again."
                  : eligibility.isLoading
                    ? "Checking account phone verification…"
                    : !eligibility.data?.phoneVerified
                      ? "Verify the phone number on your Admin account before sending a test."
                      : "A test goes only to your verified Admin account phone. Up to 3 per 24 hours; provider charges may apply."}
              </p>
              <Button
                variant="outline"
                disabled={busy || testBusy || hasUnsavedChanges || !eligibility.data?.eligible}
                onClick={sendTest}
              >
                {testBusy ? "Submitting test…" : "Send test SMS"}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
