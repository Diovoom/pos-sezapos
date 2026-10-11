import { rememberReaderSetupReturn } from "@/lib/hardware/reader-setup-return";
import { collectExportRows } from "@/lib/paginated-export";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/pos/AppShell";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { userFacingError } from "@/lib/errors/user-facing";
import {
  Loader2,
  Store,
  Users,
  Shield,
  Printer,
  Scan,
  Camera,
  DollarSign,
  Monitor,
  Package,
  Truck,
  Heart,
  Percent,
  RotateCcw,
  Wallet,
  BarChart3,
  Bell,
  Lock,
  HardDrive,
  Plug,
  Palette,
  Info,
  ScrollText,
  ShieldAlert,
  Receipt as ReceiptIcon,
  Zap,
  ClipboardList,
  Clock,
  FileSearch,
  Banknote,
  KeyRound,
  UserCog,
  LifeBuoy,
  ExternalLink,
  MessageSquare,
  Languages,
  Building2,
  ChevronRight,
} from "lucide-react";
import { BillingPanel } from "@/components/settings/BillingPanel";
import { usePermissions } from "@/hooks/usePermissions";
import { RolePermissionsPanel } from "@/components/settings/RolePermissionsPanel";
import { AuditLogPanel } from "@/components/settings/AuditLogPanel";
import { HardwareCard } from "@/components/settings/HardwareCard";
import { logAudit } from "@/lib/audit-log";
import { getActiveProvider } from "@/lib/pos/payment-terminal";
import { PaymentTerminalsPanel } from "@/components/settings/PaymentTerminalsPanel";
import { RecoverCardProcessingCostsPanel } from "@/components/settings/RecoverCardProcessingCostsPanel";
import { storeLogoFilename } from "@/lib/branding/store-logo";
import { BusinessBrandingPanel } from "@/components/settings/BusinessBrandingPanel";
import { useServerFn } from "@tanstack/react-start";
import { setMyPin } from "@/lib/employees.functions";
import {
  loadAgeSettings,
  saveAgeSettings,
  AGE_CATEGORIES,
  DEFAULT_AGE_SETTINGS,
  type AgeVerificationSettings,
} from "@/lib/age-verification";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useTranslation } from "react-i18next";
import { loadUiPreferences, saveUiPreferences, type UiPreferences } from "@/lib/ui-preferences";
import { useMe } from "@/hooks/useMe";
import { isNativeMode } from "@/lib/native";
import { PasskeyPanel } from "@/components/settings/PasskeyPanel";
import { AndroidDevicePanel } from "@/components/settings/AndroidDevicePanel";
import { NativeUsbPrinterPanel } from "@/components/settings/NativeUsbPrinterPanel";
import { CustomerDisplayPanel } from "@/components/settings/CustomerDisplayPanel";
import { PlanFeatureGate } from "@/components/PlanFeatureGate";
import { usePlanGate } from "@/hooks/useSubscription";

export const Route = createFileRoute("/_dashboard/settings")({
  head: () => ({
    meta: [
      { title: "Settings  -  SEZA POS" },
      {
        name: "description",
        content: "Store administration, hardware setup, inventory preferences, and billing.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { section?: string; checkout?: string; readerSetup?: string; readerStore?: string } => ({
    section: typeof search.section === "string" ? search.section : undefined,
    readerSetup: typeof search.readerSetup === "string" ? search.readerSetup : undefined,
    readerStore: typeof search.readerStore === "string" ? search.readerStore : undefined,
    checkout: typeof search.checkout === "string" ? search.checkout : undefined,
  }),
  component: SettingsPage,
});

type Section = {
  id: string;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  href?: string;
};
type Group = { id: string; labelKey: string; items: Section[] };

const GROUPS: Group[] = [
  {
    id: "store",
    labelKey: "settings.store_group",
    items: [
      { id: "general", labelKey: "settings.store_info", icon: Building2 },
      { id: "branding", labelKey: "settings.branding", icon: Palette },
      { id: "display", labelKey: "Customer display", icon: Monitor },
      { id: "receipt", labelKey: "settings.receipts", icon: ReceiptIcon },
      { id: "inventory", labelKey: "settings.inventory", icon: Package },
      { id: "age", labelKey: "settings.age", icon: ShieldAlert },
    ],
  },
  {
    id: "operations",
    labelKey: "settings.operations_group",
    items: [
      { id: "payments", labelKey: "Payments", icon: Wallet },
      { id: "hardware_setup", labelKey: "settings.hardware", icon: HardDrive },
      { id: "register", labelKey: "settings.cash_rules", icon: Banknote },
      { id: "reports", labelKey: "settings.reports", icon: BarChart3 },
      { id: "roles", labelKey: "settings.roles", icon: Shield },
      { id: "notifications", labelKey: "settings.notifications", icon: Bell },
      { id: "security", labelKey: "settings.security", icon: Lock },
    ],
  },
  {
    id: "account",
    labelKey: "settings.account_group",
    items: [
      { id: "account_profile", labelKey: "settings.owner_profile", icon: UserCog },
      { id: "account_password", labelKey: "settings.password", icon: Lock },
      { id: "account_pin", labelKey: "settings.manager_pin", icon: KeyRound },
      { id: "billing", labelKey: "settings.billing", icon: ReceiptIcon },
      { id: "integrations", labelKey: "settings.integrations", icon: Plug },
      { id: "appearance", labelKey: "settings.appearance", icon: Palette },
    ],
  },
  {
    id: "data_support",
    labelKey: "settings.data_group",
    items: [
      { id: "backup", labelKey: "settings.backup", icon: HardDrive },
      { id: "audit", labelKey: "settings.audit", icon: ScrollText },
      { id: "support_contact", labelKey: "settings.support", icon: LifeBuoy },
    ],
  },
];

export function SettingsPage() {
  const { t } = useTranslation();
  const search = Route.useSearch();
  useEffect(() => {
    if (search.readerSetup && search.readerStore) rememberReaderSetupReturn(new URLSearchParams({ readerSetup: search.readerSetup, readerStore: search.readerStore }).toString());
  }, [search.readerSetup, search.readerStore]);
  const requestedSection = search.section === "terminal" ? "payments" : search.section;
  const [tab, setTab] = useState(requestedSection ?? "general");
  useEffect(() => {
    if (requestedSection && requestedSection !== tab) setTab(requestedSection);
    if (search.checkout === "success") {
      toast.success("Subscription updated  -  welcome aboard!");
    }
  }, [requestedSection, search.checkout]);
  const { has, isSuper } = usePermissions();
  const planGate = usePlanGate();
  const lowStockAlertsEnabled = planGate.canFeature("low_stock_alerts");
  const me = useMe();
  const roles = me.data?.roles ?? [];
  const isOwner = roles.includes("owner");
  const isManagerLike =
    isSuper || roles.some((role) => ["owner", "admin", "manager"].includes(role));
  const nativeRegister = isNativeMode();
  const canEditSettings = isOwner || (isManagerLike && (isSuper || has("settings.edit")));
  const canEditRoles = isSuper;
  const cashierAllowed = new Set(["appearance", "hardware_setup", "payments", "support_contact"]);
  const roleVisibleGroups = GROUPS;
  const groups = isManagerLike
    ? roleVisibleGroups
    : roleVisibleGroups.map((group) => ({
        ...group,
        items: group.items.filter((item) => cashierAllowed.has(item.id)),
      })).filter((group) => group.items.length > 0);
  const allowedTabs = new Set(groups.flatMap((group) => group.items.map((item) => item.id)));

  useEffect(() => {
    if (me.isLoading) return;
    if (!allowedTabs.has(tab)) setTab(nativeRegister ? "support_contact" : "appearance");
  }, [me.isLoading, tab, nativeRegister, isManagerLike]);

  if (search.readerSetup && search.readerStore) {
    if (!me.data?.store?.id) return <p className="p-4 text-sm">Checking store access…</p>;
    if (search.readerStore !== me.data.store.id) return (
      <div className="space-y-3 p-4">
        <p className="text-sm">This reader setup is for another store. Sign in with that store’s owner account.</p>
        <Button asChild><a href="/auth">Sign in to the correct store</a></Button>
      </div>
    );
  }

  return (
    <>
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} />
      {search.readerSetup && <p className="px-4 pb-3 text-sm text-muted-foreground">When finished, return to the POS. SEZA checks your progress automatically.</p>}
      <div className="flex min-w-0 flex-col md:flex-row">
        <Tabs
          value={tab}
          onValueChange={setTab}
          orientation="vertical"
          className="flex min-w-0 flex-1 flex-col md:flex-row"
        >
          {/* Mobile: category selector */}
          <div className="md:hidden border-b p-3 bg-surface/40">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Settings section
            </label>
            <select
              value={tab}
              onChange={(e) => setTab(e.target.value)}
              className="mt-1 w-full h-11 rounded-md border bg-background px-3 text-sm"
            >
              {groups.flatMap((g) =>
                g.items
                  .filter((s) => !s.href)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {t(s.labelKey)}
                    </option>
                  )),
              )}
            </select>
          </div>
          {/* Desktop: vertical tabs sidebar */}
          <aside className="hidden w-64 shrink-0 border-r bg-surface/40 md:block">
            <TabsList className="flex flex-col h-auto items-stretch bg-transparent p-2 gap-0.5">
              {groups.map((g) => (
                <div key={g.id} className="mb-2">
                  <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {t(g.labelKey)}
                  </div>
                  {g.items.map((s) =>
                    s.href ? (
                      <Link
                        key={s.id}
                        to={s.href}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <s.icon className="size-4 shrink-0" />
                        <span className="flex-1">{t(s.labelKey)}</span>
                        <ChevronRight className="size-3 opacity-50" />
                      </Link>
                    ) : (
                      <TabsTrigger
                        key={s.id}
                        value={s.id}
                        className="justify-start gap-2 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
                      >
                        <s.icon className="size-4 shrink-0" />
                        <span className="text-sm text-left flex-1">{t(s.labelKey)}</span>
                      </TabsTrigger>
                    ),
                  )}
                </div>
              ))}
            </TabsList>
          </aside>

          <div className="min-w-0 flex-1 space-y-4 p-4 pb-28 md:p-6 md:pb-10">
            <TabsContent value="general" className="mt-0">
              <GeneralPanel canEdit={canEditSettings} />
            </TabsContent>
            <TabsContent value="branding" className="mt-0">
              <BusinessBrandingPanel />
            </TabsContent>
            {isManagerLike && (
              <TabsContent value="billing" className="mt-0">
                <BillingPanel />
              </TabsContent>
            )}
            <TabsContent value="employees" className="mt-0">
              <EmployeesPanel />
            </TabsContent>
            {isManagerLike && (
              <TabsContent value="roles" className="mt-0">
                <PlanFeatureGate feature="team_permissions" label="Custom roles and permissions">
                  <RolePermissionsPanel canEdit={canEditRoles} />
                </PlanFeatureGate>
              </TabsContent>
            )}
            <TabsContent value="payments" className="mt-0">
              <div className="space-y-4">
                <TerminalPanel canEdit={canEditSettings} />
                {isOwner && <RecoverCardProcessingCostsPanel />}
              </div>
            </TabsContent>
            <TabsContent value="receipt" className="mt-0">
              <UnifiedReceiptPanel />
            </TabsContent>
            <TabsContent value="hardware_setup" className="mt-0">
              <UnifiedHardwarePanel />
            </TabsContent>
            {/* Legacy deep-links still supported */}
            <TabsContent value="printer" className="mt-0">
              <PrinterCompatibilityPanel />
            </TabsContent>
            <TabsContent value="scanner" className="mt-0">
              <UnifiedHardwarePanel />
            </TabsContent>
            <TabsContent value="camera" className="mt-0">
              <UnifiedHardwarePanel />
            </TabsContent>
            <TabsContent value="drawer" className="mt-0">
              <UnifiedHardwarePanel />
            </TabsContent>
            <TabsContent value="cash_drawers" className="mt-0">
              <UnifiedHardwarePanel />
            </TabsContent>
            <TabsContent value="display" className="mt-0">
              <CustomerDisplayPanel />
            </TabsContent>
            <TabsContent value="setup_receipt" className="mt-0">
              <UnifiedReceiptPanel />
            </TabsContent>
            <TabsContent value="setup_email" className="mt-0">
              <UnifiedReceiptPanel />
            </TabsContent>
            <TabsContent value="setup_sms" className="mt-0">
              <UnifiedReceiptPanel />
            </TabsContent>
            <TabsContent value="setup_tax" className="mt-0">
              <GeneralPanel canEdit={canEditSettings} />
            </TabsContent>
            <TabsContent value="inventory" className="mt-0">
              <PrefPanel
                prefKey="inventory"
                title="Menu & Inventory"
                desc="Inventory thresholds, auto-reorder, expiration, and tracking preferences."
                fields={[
                  {
                    k: "low_stock_threshold",
                    label: "Low stock threshold",
                    type: "number",
                    default: "5",
                  },
                  {
                    k: "auto_reorder",
                    label: "Enable auto-reorder suggestions",
                    type: "switch",
                    default: "true",
                  },
                  {
                    k: "expiration_alerts",
                    label: "Expiration alerts",
                    type: "switch",
                    default: "false",
                  },
                  { k: "lot_tracking", label: "Lot tracking", type: "switch", default: "false" },
                  {
                    k: "waste_tracking",
                    label: "Waste tracking",
                    type: "switch",
                    default: "false",
                  },
                ]}
              />
            </TabsContent>
            <TabsContent value="register" className="mt-0">
              <PrefPanel
                prefKey="register"
                title="Cash payouts, deposits & register"
                desc="Cash drawer float, payouts, deposits, and close-of-day rules."
                fields={[
                  {
                    k: "default_float",
                    label: "Starting float ($)",
                    type: "number",
                    default: "100",
                  },
                  {
                    k: "require_close_reason",
                    label: "Require reason if cash differs",
                    type: "switch",
                    default: "true",
                  },
                  {
                    k: "over_short_alert",
                    label: "Alert threshold ($)",
                    type: "number",
                    default: "5",
                  },
                  {
                    k: "allow_payouts",
                    label: "Allow cash payouts",
                    type: "switch",
                    default: "true",
                  },
                  {
                    k: "allow_deposits",
                    label: "Allow mid-shift deposits",
                    type: "switch",
                    default: "true",
                  },
                ]}
              />
            </TabsContent>
            <TabsContent value="reports" className="mt-0">
              <PrefPanel
                prefKey="reports"
                title="Reports"
                desc="Default report windows and export preferences."
                fields={[
                  {
                    k: "default_range",
                    label: "Default range (days)",
                    type: "number",
                    default: "7",
                  },
                  {
                    k: "email_daily_summary",
                    label: "Email daily summary",
                    type: "switch",
                    default: "false",
                  },
                  {
                    k: "summary_recipients",
                    label: "Summary recipients (comma separated emails)",
                    type: "text",
                    default: "",
                  },
                ]}
              />
            </TabsContent>
            <TabsContent value="notifications" className="mt-0">
              <PrefPanel
                prefKey="notifications"
                title="Notifications"
                desc="Toggle which events trigger notifications."
                fields={[
                  ...(lowStockAlertsEnabled
                    ? [{ k: "low_stock", label: "Low stock", type: "switch" as const, default: "true" }]
                    : []),
                  { k: "refund_alerts", label: "Refund alerts", type: "switch", default: "true" },
                  {
                    k: "failed_payments",
                    label: "Failed payments",
                    type: "switch",
                    default: "true",
                  },
                  {
                    k: "terminal_offline",
                    label: "Terminal offline",
                    type: "switch",
                    default: "true",
                  },
                  {
                    k: "printer_offline",
                    label: "Printer offline",
                    type: "switch",
                    default: "true",
                  },
                  {
                    k: "employee_login",
                    label: "Employee login alerts",
                    type: "switch",
                    default: "false",
                  },
                ]}
              />
            </TabsContent>
            <TabsContent value="security" className="mt-0 space-y-4">
              <PasskeyPanel />
              <AndroidDevicePanel />
              <PrefPanel
                prefKey="security"
                title="Security"
                desc="PIN, password, and session policies."
                fields={[
                  {
                    k: "session_minutes",
                    label: "Session timeout (minutes)",
                    type: "number",
                    default: "480",
                  },
                  { k: "pin_length", label: "PIN length", type: "number", default: "6" },
                  {
                    k: "password_min_length",
                    label: "Password min length",
                    type: "number",
                    default: "8",
                  },
                  {
                    k: "failed_login_lockout",
                    label: "Lockout after N failed logins",
                    type: "number",
                    default: "5",
                  },
                  {
                    k: "require_2fa_managers",
                    label: "Require 2FA for managers/owners",
                    type: "switch",
                    default: "false",
                  },
                ]}
              />
            </TabsContent>
            <TabsContent value="age" className="mt-0">
              <AgeVerificationPanel />
            </TabsContent>
            <TabsContent value="audit" className="mt-0">
              <PlanFeatureGate feature="audit_history" label="Merchant audit log access">
                <AuditLogPanel />
              </PlanFeatureGate>
            </TabsContent>
            <TabsContent value="backup" className="mt-0">
              <BackupPanel />
            </TabsContent>
            <TabsContent value="integrations" className="mt-0">
              <IntegrationsPanel />
            </TabsContent>
            <TabsContent value="appearance" className="mt-0">
              <AppearancePanel />
            </TabsContent>
            <TabsContent value="about" className="mt-0">
              <AboutPanel />
            </TabsContent>
            {/* setup_email, setup_sms, setup_tax handled above via unified panels */}
            {isManagerLike && (
              <TabsContent value="account_pin" className="mt-0">
                <ChangePinPanel />
              </TabsContent>
            )}
            {isManagerLike && (
              <TabsContent value="account_password" className="mt-0">
                <ChangePasswordPanel />
              </TabsContent>
            )}
            {isManagerLike && (
              <TabsContent value="account_profile" className="mt-0">
                <ProfilePanel />
              </TabsContent>
            )}
            <TabsContent value="support_contact" className="mt-0">
              <SupportPanel kind="contact" />
            </TabsContent>
            <TabsContent value="support_website" className="mt-0">
              <SupportPanel kind="website" />
            </TabsContent>
            <TabsContent value="support_status" className="mt-0">
              <SupportPanel kind="status" />
            </TabsContent>
            <TabsContent value="support_releases" className="mt-0">
              <SupportPanel kind="releases" />
            </TabsContent>
          </div>
        </Tabs>
      </div>
    </>
  );
}

/* ================= Account & Setup add-on panels ================= */

function ChangePinPanel() {
  const setPin = useServerFn(setMyPin);
  const [pin, setPinVal] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!/^\d{6}$/.test(pin)) return toast.error("PIN must be exactly 6 digits");
    if (pin !== confirm) return toast.error("PINs do not match");
    setBusy(true);
    try {
      await setPin({ data: { pin } });
      toast.success("PIN updated");
      setPinVal("");
      setConfirm("");
    } catch (e) {
      toast.error(userFacingError(e, "Update failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>Change PIN</CardTitle>
        <CardDescription>Your 6-digit quick sign-in PIN.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2">
          <Label>New PIN</Label>
          <Input
            name="new-pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPinVal(e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <div className="space-y-2">
          <Label>Confirm PIN</Label>
          <Input
            name="confirm-pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <Button onClick={submit} disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin mr-2" />}Update PIN
        </Button>
      </CardContent>
    </Card>
  );
}

function ChangePasswordPanel() {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (pw.length < 8) return toast.error("Password must be at least 8 characters");
    if (pw !== confirm) return toast.error("Passwords do not match");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast.error(userFacingError(error, "This update could not be saved. Please try again."));
    toast.success("Password updated");
    setPw("");
    setConfirm("");
  };
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>Change Password</CardTitle>
        <CardDescription>Used for email sign-in and account recovery.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2">
          <Label>New password</Label>
          <Input
            name="new-password"
            type="password"
            autoComplete="new-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            minLength={8}
          />
        </div>
        <div className="space-y-2">
          <Label>Confirm password</Label>
          <Input
            name="new-password-confirmation"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            minLength={8}
          />
        </div>
        <Button onClick={submit} disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin mr-2" />}Update password
        </Button>
      </CardContent>
    </Card>
  );
}

function ProfilePanel() {
  const qc = useQueryClient();
  const { data: profile } = useQuery({
    queryKey: ["me-profile"],
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return null;
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", u.user.id)
        .maybeSingle();
      return data;
    },
  });
  const [form, setForm] = useState<Record<string, string>>({});
  useEffect(() => {
    if (profile) {
      const p = profile as any;
      setForm({
        first_name: p.first_name ?? "",
        last_name: p.last_name ?? "",
        phone: p.phone ?? "",
      });
    }
  }, [profile]);
  const save = async () => {
    const p = profile as any;
    if (!p?.id) return;

    const { error } = await (supabase.from as any)("profiles")
      .update({
        first_name: form.first_name || null,
        last_name: form.last_name || null,
        full_name: `${form.first_name ?? ""} ${form.last_name ?? ""}`.trim() || null,
        phone: form.phone || null,
      })
      .eq("id", p.id);
    if (error) return toast.error(userFacingError(error, "This update could not be saved. Please try again."));
    toast.success("Profile updated");
    qc.invalidateQueries({ queryKey: ["me"] });
    qc.invalidateQueries({ queryKey: ["me-profile"] });
  };
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>Update Profile</CardTitle>
        <CardDescription>Your name and phone number.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2">
          <Label>First name</Label>
          <Input
            value={form.first_name ?? ""}
            onChange={(e) => setForm({ ...form, first_name: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label>Last name</Label>
          <Input
            value={form.last_name ?? ""}
            onChange={(e) => setForm({ ...form, last_name: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label>Phone</Label>
          <Input
            value={form.phone ?? ""}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </div>
        <Button onClick={save}>Save profile</Button>
      </CardContent>
    </Card>
  );
}

function EmailSetupPanel() {
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Email Setup</CardTitle>
        <CardDescription>
          Transactional and receipt emails are managed by SEZA Technologies Inc.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="rounded-md border p-3 flex items-center justify-between">
          <span>Delivery status</span>
          <Badge variant="outline" className="bg-success/15 text-success border-success/30">
            Active
          </Badge>
        </div>
        <p className="text-muted-foreground">
          To customize the sender domain (e.g. notify.yourdomain.com), open the Email domain
          settings from the Backend view.
        </p>
      </CardContent>
    </Card>
  );
}

function SmsSetupPanel() {
  return <p className="text-sm text-muted-foreground">SEZA manages SMS delivery. Your cashiers can send SMS receipts when your plan includes them.</p>;
}

function TaxSetupPanel() {
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Tax Setup</CardTitle>
        <CardDescription>
          The store-wide tax rate is configured under Store Information.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link to="/settings" search={{ section: "general" }}>
            Open Store Information
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function SupportPanel({ kind }: { kind: "contact" | "website" | "status" | "releases" }) {
  const map = {
    contact: {
      title: "Contact SEZA Support",
      desc: "Owner support is available by email and phone. Live in-app chat stays on the Android register.",
      body: (
        <div className="space-y-3">
          <p className="text-muted-foreground">
            For account, billing, setup, or hardware help, contact SEZA directly.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <a href="mailto:support@sezapos.com">Email support</a>
            </Button>
            <Button asChild variant="outline">
              <a href="tel:+18286758348">Call +1 (828) 675-8348</a>
            </Button>
          </div>
        </div>
      ),
    },
    website: {
      title: "Support Website",
      desc: "Docs, guides, and how-tos.",
      body: (
        <Button asChild>
          <a href="https://sezapos.com/support" target="_blank" rel="noreferrer">
            Open support site <ExternalLink className="size-4 ml-2" />
          </a>
        </Button>
      ),
    },
    status: {
      title: "System Status",
      desc: "Live service health.",
      body: (
        <Button asChild>
          <a href="https://sezapos.com/status" target="_blank" rel="noreferrer">
            Open status page <ExternalLink className="size-4 ml-2" />
          </a>
        </Button>
      ),
    },
    releases: {
      title: "Release Notes",
      desc: "Latest updates and improvements.",
      body: (
        <p className="text-sm text-muted-foreground">
          Version 1.2.2 - reliable offline cash operations, Android clock-out and receipt delivery,
          persistent screen sharing, complete-page language coverage, and production support
          workflows.
        </p>
      ),
    },
  }[kind];
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <LifeBuoy className="size-5" />
          {map.title}
        </CardTitle>
        <CardDescription>{map.desc}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">{map.body}</CardContent>
    </Card>
  );
}

/* ================= General ================= */

function GeneralPanel({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const storeId = (me?.profile?.store_id ?? me?.store?.id) as string | undefined;

  const { data: store } = useQuery({
    queryKey: ["store", storeId],
    enabled: Boolean(storeId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      if (!storeId) return null;
      const { data, error } = await supabase.from("stores").select("*").eq("id", storeId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const [form, setForm] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!store) return;
    const s = store as any;
    setForm({
      name: s.name ?? "",
      business_type: s.business_type ?? "",
      address: s.address ?? "",
      city: s.city ?? "",
      state: s.state ?? "",
      zip: s.zip ?? "",
      country: s.country ?? "US",
      phone: s.phone ?? "",
      email: s.email ?? "",
      website: s.website ?? "",
      tax_id: s.tax_id ?? "",
      tax_rate: String(Math.round(Number(s.tax_rate ?? 0.0825) * 10000) / 100),
      currency: s.currency ?? "USD",
      language: s.language ?? "en",
      time_zone: s.time_zone ?? "America/New_York",
      date_format: s.date_format ?? "MM/DD/YYYY",
    });
  }, [store]);

  const save = useMutation({
    mutationFn: async () => {
      if (!storeId) return;
      const name = (form.name ?? "").trim();
      if (!name) throw new Error("Store name is required.");

      const taxPercent = Number(form.tax_rate);
      if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 100) {
        throw new Error("Tax rate must be between 0 and 100 percent.");
      }

      const patch: Record<string, unknown> = {
        name,
        business_type: form.business_type || null,
        address: form.address || null,
        city: form.city || null,
        state: form.state || null,
        zip: form.zip || null,
        country: form.country || null,
        phone: form.phone || null,
        email: form.email || null,
        website: form.website || null,
        tax_id: form.tax_id || null,
        tax_rate: taxPercent / 100,
        currency: form.currency,
        language: form.language,
        time_zone: form.time_zone,
        date_format: form.date_format,
      };

      const { data: updated, error } = await (supabase.from as any)("stores")
        .update(patch)
        .eq("id", storeId)
        .select("*")
        .single();
      if (error) throw error;
      void logAudit({
        action: "settings.update",
        entity: "store",
        details: { section: "general" },
      });
      return updated as any;
    },
    onSuccess: (updated) => {
      if (!updated || !storeId) return;
      toast.success("Store settings saved");
      qc.setQueryData(["store", storeId], updated);
      qc.setQueryData(["store"], updated);
      qc.setQueryData(["me"], (current: any) =>
        current ? { ...current, store: { ...(current.store ?? {}), ...updated } } : current,
      );
      void Promise.all([
        qc.invalidateQueries({ queryKey: ["me"] }),
        qc.invalidateQueries({ queryKey: ["store-branding", storeId] }),
        qc.invalidateQueries({ queryKey: ["owner-store-locations"] }),
        qc.invalidateQueries({ queryKey: ["subscription", storeId] }),
      ]);
    },
    onError: (e) => toast.error(userFacingError(e, "Save failed")),
  });

  const field = (
    k: string,
    label: string,
    options: {
      type?: string;
      cols?: number;
      inputMode?: "none" | "text" | "tel" | "url" | "email" | "numeric" | "decimal" | "search";
      step?: string;
    } = {},
  ) => (
    <div key={k} className={`space-y-2 ${options.cols === 2 ? "col-span-2" : ""}`}>
      <Label htmlFor={`store-${k}`}>{label}</Label>
      <Input
        id={`store-${k}`}
        type={options.type ?? "text"}
        inputMode={options.inputMode}
        step={options.step}
        disabled={!canEdit}
        value={form[k] ?? ""}
        onChange={(e) => setForm((current) => ({ ...current, [k]: e.target.value }))}
      />
    </div>
  );

  return (
    <Card className="max-w-4xl">
      <CardHeader>
        <CardTitle>General</CardTitle>
        <CardDescription>
          Business identity, contact, and locale. Shown on receipts, reports, and every paired POS.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {field("name", "Store name")}
          {field("business_type", "Business type")}
          {field("address", "Street address", { cols: 2 })}
          {field("city", "City")}
          {field("state", "State / Region")}
          {field("zip", "ZIP / Postal code")}
          {field("country", "Country")}
          {field("phone", "Phone", { inputMode: "tel" })}
          {field("email", "Email", { type: "email", inputMode: "email" })}
          {field("website", "Website", { inputMode: "url" })}
          {field("tax_id", "Tax ID / EIN")}
          {field("tax_rate", "Tax rate (%)", { type: "number", inputMode: "decimal", step: "0.001" })}
          {field("currency", "Currency")}
          {field("language", "Language")}
          {field("time_zone", "Time zone")}
          {field("date_format", "Date format")}
          <div className="col-span-2 flex items-center gap-3 border-t pt-3">
            {store?.logo_url && <img src={store.logo_url} alt="Store logo" className="size-14 rounded border object-contain" />}
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">Store logo</p>
              <p className="max-w-56 truncate text-xs text-muted-foreground">{storeLogoFilename(store?.logo_url) || "No logo uploaded"}</p>
              <Link className="text-sm underline" to="/settings" search={{ section: "branding" }}>Change logo</Link>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 pt-2 border-t">
          <Button onClick={() => save.mutate()} disabled={!canEdit || save.isPending}>
            {save.isPending && <Loader2 className="size-4 animate-spin mr-2" />}
            Save general settings
          </Button>

        </div>
        <p className="text-xs text-muted-foreground">
          Changes are pushed to active Android registers automatically. You should not need to close or reopen the POS.
        </p>
      </CardContent>
    </Card>
  );
}

/* ================= Employees (redirect card) ================= */

function EmployeesPanel() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Employees</CardTitle>
        <CardDescription>
          Employee onboarding, quick-login, PINs, and profiles live in the Employees section.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <a href="/employees">Open Employees</a>
        </Button>
      </CardContent>
    </Card>
  );
}

/* ================= Terminal ================= */

function TerminalPanel({ canEdit }: { canEdit: boolean }) {
  return <PaymentTerminalsPanel canEdit={canEdit} />;
}

/* ================= Simple pref panel ================= */

type Field = { k: string; label: string; type: "text" | "number" | "switch"; default: string };

function PrefPanel({
  prefKey,
  title,
  desc,
  fields,
}: {
  prefKey: string;
  title: string;
  desc: string;
  fields: Field[];
}) {
  const storageKey = `pos.prefs.${prefKey}`;
  const [state, setState] = useState<Record<string, string>>(() => {
    try {
      return {
        ...Object.fromEntries(fields.map((f) => [f.k, f.default])),
        ...JSON.parse(localStorage.getItem(storageKey) ?? "{}"),
      };
    } catch {
      return Object.fromEntries(fields.map((f) => [f.k, f.default]));
    }
  });
  const save = () => {
    localStorage.setItem(storageKey, JSON.stringify(state));
    void logAudit({
      action: "settings.update",
      entity: prefKey,
      details: { keys: Object.keys(state) },
    });
    toast.success(`${title} saved`);
  };
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{desc}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {fields.map((f) => (
          <div
            key={f.k}
            className={
              f.type === "switch" ? "flex items-center justify-between gap-4" : "space-y-2"
            }
          >
            <Label className={f.type === "switch" ? "flex-1" : ""}>{f.label}</Label>
            {f.type === "switch" ? (
              <Switch
                checked={state[f.k] === "true"}
                onCheckedChange={(v) => setState({ ...state, [f.k]: v ? "true" : "false" })}
              />
            ) : (
              <Input
                type={f.type}
                value={state[f.k] ?? ""}
                onChange={(e) => setState({ ...state, [f.k]: e.target.value })}
              />
            )}
          </div>
        ))}
        <Button onClick={save}>Save {title.toLowerCase()}</Button>
      </CardContent>
    </Card>
  );
}

/* ================= Unified panels ================= */

function UnifiedReceiptPanel() {
  return (
    <div className="space-y-4 max-w-3xl">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ReceiptIcon className="size-5" />
            Receipts & Customer Messaging
          </CardTitle>
          <CardDescription>
            Configure receipt content and customer delivery. Printer pairing, paper width, test
            printing and drawer wiring are configured on the Android register.
          </CardDescription>
        </CardHeader>
      </Card>

      <ReceiptPreferences />

      <Card>
        <CardHeader>
          <CardTitle>Email receipts</CardTitle>
          <CardDescription>
            Transactional receipts sent through the configured email service.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="rounded-md border p-3 flex items-center justify-between">
            <span>Delivery status</span>
            <Badge variant="outline" className="bg-success/15 text-success border-success/30">
              Active
            </Badge>
          </div>
        </CardContent>
      </Card>

      <PlanFeatureGate feature="sms_receipts" label="SMS receipts">
        <Card>
          <CardHeader>
            <CardTitle>SMS receipts</CardTitle>
            <CardDescription>Text a receipt link to the customer's phone.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">SMS delivery is managed by SEZA. When enabled for your plan, employees can send receipts from the POS.</p>
          </CardContent>
        </Card>
      </PlanFeatureGate>
    </div>
  );
}

function PrinterCompatibilityPanel() {
  return (
    <div className="space-y-4 max-w-3xl">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Printer className="size-5" />
            Receipt printer setup
          </CardTitle>
          <CardDescription>
            Use the same receipt screen on the web POS and Android register.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="rounded-md border p-4">
            <div className="font-medium">Linux or desktop web POS</div>
            <p className="mt-1 text-muted-foreground">
              Install the printer in Linux, select the correct 58 mm or 80 mm paper size, then use
              Print from the completed-sale receipt. SEZA opens the operating system print dialog so
              USB and network printers supported by Linux can be used without a browser extension.
            </p>
          </div>
          <div className="rounded-md border p-4">
            <div className="font-medium">Android POS</div>
            <p className="mt-1 text-muted-foreground">
              Pair a compatible Bluetooth ESC/POS printer from the register Hardware screen. Auto
              print and cash-drawer pulses run locally on that Android register.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Printer failures never reverse a completed sale. The receipt remains available for
            reprinting after the connection is restored.
          </p>
        </CardContent>
      </Card>
      <ReceiptPreferences />
    </div>
  );
}

function UnifiedHardwarePanel() {
  if (isNativeMode()) {
    return (
      <div className="max-w-3xl space-y-4">
        <NativeUsbPrinterPanel />
        <HardwareCard kind="scanner" title="Barcode scanner" description="USB/HID scanner assigned to this register." transports={["hid", "usb"]} />
        <HardwareCard kind="display" title="Customer display" description="Customer-facing secondary display assigned to this register." transports={["usb"]} />
      </div>
    );
  }
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardDrive className="size-5" />
          Hardware & Register Status
        </CardTitle>
        <CardDescription>
          Physical hardware belongs to each Android POS register. Use the register itself to pair,
          test or change a printer, scanner, cash drawer, customer display or payment terminal.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          This dashboard receives a read-only heartbeat from every paired register, including online
          status, printer state, last scan, drawer errors and payment-terminal state.
        </p>
        <Button asChild>
          <Link to="/devices">
            <Monitor className="size-4 mr-2" />
            Open POS device status
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

/* ================= Receipt / Scanner / Camera / Display ================= */

function ReceiptPreferences() {
  const planGate = usePlanGate();
  const smsIncluded = planGate.canFeature("sms_receipts");
  return (
    <PrefPanel
      prefKey="receipt"
      title="Receipt preferences"
      desc="Format, footer, and delivery."
      fields={[
        { k: "width_mm", label: "Receipt width (58 or 80 mm)", type: "number", default: "80" },
        { k: "auto_print", label: "Auto-print after sale", type: "switch", default: "true" },
        { k: "show_logo", label: "Show store logo", type: "switch", default: "true" },
        {
          k: "footer",
          label: "Footer message",
          type: "text",
          default: "Thank you for your business!",
        },
        {
          k: "return_policy",
          label: "Return policy line",
          type: "text",
          default: "Returns within 30 days with receipt.",
        },
        { k: "qr_code", label: "Include QR code", type: "switch", default: "false" },
        { k: "email_receipt", label: "Offer email receipt", type: "switch", default: "true" },
        ...(smsIncluded
          ? [{ k: "sms_receipt", label: "Offer SMS receipt", type: "switch" as const, default: "false" }]
          : []),
      ]}
    />
  );
}

function ScannerPreferences() {
  return (
    <PrefPanel
      prefKey="scanner"
      title="Scanner behavior"
      desc="How scans are processed at the POS."
      fields={[
        { k: "auto_add", label: "Auto-add product on scan", type: "switch", default: "true" },
        { k: "beep", label: "Play sound on scan", type: "switch", default: "true" },
        { k: "continuous", label: "Continuous scan mode", type: "switch", default: "false" },
      ]}
    />
  );
}

function CameraPanel() {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Camera scanner</CardTitle>
          <CardDescription>
            Uses the device camera to scan UPC / EAN / QR / Code128 barcodes. Requires HTTPS and
            camera permission.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Open the POS or a product form and press the camera button next to the barcode field.
          </p>
        </CardContent>
      </Card>
      <PrefPanel
        prefKey="camera"
        title="Camera behavior"
        desc="How camera scans are processed."
        fields={[
          {
            k: "auto_close",
            label: "Auto-close after successful scan",
            type: "switch",
            default: "true",
          },
          {
            k: "lookup_online",
            label: "Auto-lookup unknown barcodes online",
            type: "switch",
            default: "true",
          },
          { k: "beep", label: "Play sound on scan", type: "switch", default: "true" },
        ]}
      />
    </div>
  );
}


/* ================= Backup / Integrations / Appearance / About ================= */

function BackupPanel() {
  const me = useMe();
  const [exporting, setExporting] = useState(false);
  const doExport = async () => {
    const storeId = me.data?.store?.id;
    if (!storeId) return toast.error("Store is unavailable. Please sign in again.");
    setExporting(true);
    try {
    const exportedAt = new Date().toISOString();
    const tables = ["stores", "products", "categories", "sales", "sale_items", "sale_payments", "refunds", "refund_items"] as const;
    const entries = await Promise.all(tables.map(async (table) => {
      const parent = table === "sale_items" ? "sales" : table === "refund_items" ? "refunds" : null;
      const rows = await collectExportRows<Record<string, unknown> & { id: string }>((after) => {
        let query = (supabase.from as any)(table).select(parent ? `*,${parent}!inner(store_id)` : "*")
          .lte("created_at", exportedAt).order("id").limit(1000);
        query = query.eq(parent ? `${parent}.store_id` : table === "stores" ? "id" : "store_id", storeId);
        if (after) query = query.gt("id", after);
        return query;
      });
      return [table, rows.map((row) => { if (!parent) return row; const copy = { ...row }; delete copy[parent]; return copy; })];
    }));
    const dump = { exported_at: exportedAt, store_id: storeId, ...Object.fromEntries(entries) };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `seza-store-data-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    void logAudit({
      action: "settings.update",
      entity: "backup",
      details: { type: "manual_export" },
    });
    } catch (error) {
      toast.error(userFacingError(error, "Export failed. No partial backup was downloaded."));
    } finally { setExporting(false); }
  };
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Data Backup & Export</CardTitle>
        <CardDescription>
          Download a JSON copy of this store's business data. This exports merchant data - not the
          SEZA application source code. Your code history is stored in GitHub.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="rounded-md border p-3 text-sm bg-surface/40 space-y-1">
          <div className="font-medium">Included in this export</div>
          <div className="text-muted-foreground">
            Store settings, products, categories, sales, sale items, payment records, refunds, and refund items
            available to your account.
          </div>
        </div>
        <Button onClick={doExport} disabled={exporting}>{exporting ? "Preparing export…" : "Download store data"}</Button>
      </CardContent>
    </Card>
  );
}

function IntegrationsPanel() {
  const me = useMe();
  const storeId = (me.data?.profile?.store_id ?? me.data?.store?.id) as string | undefined;
  const { data: stripeState, isLoading } = useQuery({
    queryKey: ["settings-stripe-integration", storeId],
    enabled: !!storeId,
    queryFn: async () => {
      const { data, error } = await (supabase.from as any)("stores")
        .select(
          "stripe_connected_account_id,stripe_connect_status,stripe_card_payments_status,stripe_terminal_location_id",
        )
        .eq("id", storeId)
        .maybeSingle();
      if (error) throw error;
      return data as
        | {
            stripe_connected_account_id?: string | null;
            stripe_connect_status?: string | null;
            stripe_card_payments_status?: string | null;
            stripe_terminal_location_id?: string | null;
          }
        | null;
    },
    staleTime: 30_000,
  });

  const accountReady = !!stripeState?.stripe_connected_account_id;
  const paymentsReady = ["active", "enabled", "ready"].includes(
    String(stripeState?.stripe_card_payments_status ?? "").toLowerCase(),
  );
  const status = isLoading
    ? "Checking"
    : accountReady && paymentsReady
      ? "Connected"
      : accountReady
        ? "Setup incomplete"
        : "Not connected";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Integrations</CardTitle>
        <CardDescription>Payment services connected to this SEZA store.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border p-4 flex items-center justify-between gap-4">
          <div>
            <div className="font-medium">Stripe</div>
            <div className="text-sm text-muted-foreground">Payments and card terminal</div>
          </div>
          <Badge
            variant="outline"
            className={
              status === "Connected"
                ? "border-success text-success"
                : status === "Setup incomplete"
                  ? "border-warning text-warning"
                  : undefined
            }
          >
            {status}
          </Badge>
        </div>
      </CardContent>
    </Card>
  );
}

function AppearancePanel() {
  const { t } = useTranslation();
  const [prefs, setPrefs] = useState<UiPreferences>(() => loadUiPreferences());

  const update = <K extends keyof UiPreferences>(key: K, value: UiPreferences[K]) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    saveUiPreferences(next);
  };

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>{t("settings.appearance")}</CardTitle>
        <CardDescription>
          Theme, spacing, text size and the store-wide interface language.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <Label>{t("settings.theme")}</Label>
          <div className="flex flex-wrap gap-2">
            {(["light", "dark", "system"] as const).map((theme) => (
              <Button
                key={theme}
                size="sm"
                variant={prefs.theme === theme ? "default" : "outline"}
                onClick={() => update("theme", theme)}
                className="capitalize"
              >
                {theme}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label>{t("settings.density")}</Label>
          <div className="flex gap-2">
            {(["comfortable", "compact"] as const).map((density) => (
              <Button
                key={density}
                size="sm"
                variant={prefs.density === density ? "default" : "outline"}
                onClick={() => update("density", density)}
              >
                {t(`settings.${density}`)}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label>{t("settings.text_size")}</Label>
          <div className="flex gap-2">
            {(["small", "normal", "large"] as const).map((size) => (
              <Button
                key={size}
                size="sm"
                variant={prefs.textScale === size ? "default" : "outline"}
                onClick={() => update("textScale", size)}
              >
                {t(`settings.${size}`)}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-md border p-3">
          <div>
            <Label>{t("settings.touch_mode")}</Label>
            <p className="text-xs text-muted-foreground">Larger buttons and input targets.</p>
          </div>
          <Switch checked={prefs.touchMode} onCheckedChange={(v) => update("touchMode", v)} />
        </div>

        <div className="flex items-center gap-3 border-t pt-4">
          <Label className="flex-1 flex items-center gap-2">
            <Languages className="size-4" />
            {t("settings.language")}
          </Label>
          <LanguageSwitcher />
        </div>
        <p className="text-xs text-muted-foreground">
          Changes apply immediately. Store language and branding also sync to online Android
          registers.
        </p>
      </CardContent>
    </Card>
  );
}

function AboutPanel() {
  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>About</CardTitle>
        <CardDescription>Software and support.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <Row k="Software version" v="1.2.2" />
        <Row k="Build" v={new Date().toISOString().slice(0, 10)} />
        <Row k="License" v="Commercial" />
        <Row k="Support" v="support@sezapos.com" />
      </CardContent>
    </Card>
  );
}
function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between border-b py-2 last:border-b-0">
      <span className="text-muted-foreground">{k}</span>
      <span className="font-mono">{v}</span>
    </div>
  );
}

/* ================= Age Verification ================= */

function AgeVerificationPanel() {
  const [s, setS] = useState<AgeVerificationSettings>(() => loadAgeSettings());
  const update = <K extends keyof AgeVerificationSettings>(k: K, v: AgeVerificationSettings[K]) =>
    setS((cur) => ({ ...cur, [k]: v }));
  const setMinAge = (cat: string, v: number) =>
    setS((cur) => ({ ...cur, categoryMinAges: { ...cur.categoryMinAges, [cat]: v } }));

  const save = () => {
    saveAgeSettings(s);
    void logAudit({
      action: "settings.update",
      entity: "age_verification",
      details: { enabled: s.enabled },
    });
    toast.success("Age verification settings saved");
  };
  const reset = () => setS(DEFAULT_AGE_SETTINGS);

  const idTypes = [
    "Driver's License",
    "State ID",
    "Passport",
    "Military ID",
    "Tribal ID",
    "Foreign Passport",
  ];
  const toggleIdType = (label: string) => {
    const has = s.acceptedIdTypes.includes(label);
    update(
      "acceptedIdTypes",
      has ? s.acceptedIdTypes.filter((x) => x !== label) : [...s.acceptedIdTypes, label],
    );
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">Age Verification</CardTitle>
          <CardDescription>
            Configure ID verification for age-restricted products. Rules apply globally at checkout;
            per-product age limits live on each product.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ToggleRow
            label="Enable age verification"
            desc="Pauses checkout when age-restricted products are in the cart until an ID is verified."
            checked={s.enabled}
            onChange={(v) => update("enabled", v)}
          />
          <ToggleRow
            label="Require ID scan for every restricted transaction"
            desc="If disabled, verification carries over within the same shift for the same customer profile."
            checked={s.requireIdEveryTime}
            onChange={(v) => update("requireIdEveryTime", v)}
          />
          <ToggleRow
            label="Allow manual date-of-birth entry"
            desc="Cashiers can type a DOB when a customer's ID cannot be scanned."
            checked={s.allowManualEntry}
            onChange={(v) => update("allowManualEntry", v)}
          />
          <ToggleRow
            label="Require manager approval for manual entry"
            desc="Manual DOB entry requires a manager PIN and is recorded in the audit log."
            checked={s.requireManagerForManual}
            onChange={(v) => update("requireManagerForManual", v)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Minimum age by category</CardTitle>
          <CardDescription>
            Local law prevails. Set the minimum legal age for each restricted category sold at this
            store.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {AGE_CATEGORIES.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-3 border rounded-md p-3"
              >
                <Label className="flex-1">{c.label}</Label>
                <Input
                  type="number"
                  min={13}
                  max={99}
                  className="w-20"
                  value={s.categoryMinAges[c.id] ?? 21}
                  onChange={(e) => setMinAge(c.id, Number(e.target.value) || 21)}
                />
                <span className="text-xs text-muted-foreground w-6 text-right">+</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Accepted ID types</CardTitle>
          <CardDescription>
            Only these documents may be used for verification at this location.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {idTypes.map((t) => (
            <button
              key={t}
              onClick={() => toggleIdType(t)}
              className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                s.acceptedIdTypes.includes(t)
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card hover:bg-accent"
              }`}
            >
              {t}
            </button>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Privacy & retention</CardTitle>
          <CardDescription>
            Only masked identifiers (name initial, last 4 of the document number, DOB) are stored.
            Full ID numbers and addresses are never persisted.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <Label className="flex-1">Audit log retention (days)</Label>
            <Input
              type="number"
              min={30}
              max={3650}
              className="w-28"
              value={s.retentionDays}
              onChange={(e) => update("retentionDays", Number(e.target.value) || 365)}
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <Button onClick={save}>Save age verification settings</Button>
        <Button variant="outline" onClick={reset}>
          Reset to defaults
        </Button>
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b last:border-b-0">
      <div className="flex-1">
        <Label className="font-medium">{label}</Label>
        <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
