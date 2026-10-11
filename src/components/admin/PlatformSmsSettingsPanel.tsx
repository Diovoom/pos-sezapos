import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminGetSmsProvider, adminSaveSmsProvider } from "@/lib/admin/company-admin.functions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export function PlatformSmsSettingsPanel() {
  const load = useServerFn(adminGetSmsProvider);
  const save = useServerFn(adminSaveSmsProvider);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["platform_sms_config"], queryFn: () => load(), retry: false });
  const [busy, setBusy] = useState(false);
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
    setAccountSid(""); setAuthToken("");
  }, [q.data]);
  const submit = async () => {
    setBusy(true);
    try {
      await save({ data: { provider: "twilio", accountSid, authToken, fromNumber, senderId, defaultCountry, enabled } });
      setAccountSid(""); setAuthToken("");
      await qc.invalidateQueries({ queryKey: ["platform_sms_config"] });
      toast.success("SEZA SMS settings saved");
    } catch { toast.error("Unable to save SMS settings. Please verify the credentials."); }
    finally { setBusy(false); }
  };
  return (
    <Card>
      <CardHeader><CardTitle>SMS receipts</CardTitle>
        <CardDescription>SEZA platform configuration. Merchant owners and managers cannot access provider credentials.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isLoading && <p className="text-sm">Loading SMS settings…</p>}
        {q.isError && <p role="alert" className="text-sm text-destructive">Could not load SMS settings. Check the database migration and Admin access.</p>}
        {q.data && <>
          <p className="text-sm text-muted-foreground">Twilio {q.data.credentialsConfigured ? "credentials saved" : "not yet configured"}</p>
          <div className="space-y-1"><Label>Account SID (leave blank to keep existing)</Label>
            <Input autoComplete="off" value={accountSid} onChange={e => setAccountSid(e.target.value)} placeholder="AC…" /></div>
          <div className="space-y-1"><Label>Auth token (leave blank to keep existing)</Label>
            <Input type="password" autoComplete="new-password" value={authToken} onChange={e => setAuthToken(e.target.value)} /></div>
          <div className="space-y-1"><Label>Sending phone number</Label>
            <Input value={fromNumber} onChange={e => setFromNumber(e.target.value)} placeholder="+15551234567" /></div>
          <div className="space-y-1"><Label>Sender name (optional)</Label>
            <Input value={senderId} onChange={e => setSenderId(e.target.value)} /></div>
          <div className="space-y-1"><Label>Default country</Label>
            <Input maxLength={2} value={defaultCountry} onChange={e => setDefaultCountry(e.target.value)} /></div>
          <div className="flex items-center justify-between"><Label>Enable platform SMS sending</Label>
            <Switch checked={enabled} onCheckedChange={setEnabled} /></div>
          <Button onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save SMS provider"}</Button>
        </>}
      </CardContent>
    </Card>
  );
}
