-- Restore the subscription invoice ledger expected by the Stripe billing webhook.
-- Safe to apply again after the live hotfix; does not alter existing merchant records.
CREATE TABLE IF NOT EXISTS public.merchant_billing_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stripe_event_id text UNIQUE,
  stripe_invoice_id text UNIQUE,
  stripe_payment_intent_id text,
  stripe_customer_id text,
  stripe_subscription_id text,
  store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  environment text NOT NULL CHECK (environment IN ('sandbox', 'live')),
  status text NOT NULL,
  amount_due_cents bigint NOT NULL DEFAULT 0,
  amount_paid_cents bigint NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'usd',
  billing_reason text,
  hosted_invoice_url text,
  invoice_pdf_url text,
  failure_message text,
  period_start timestamptz,
  period_end timestamptz,
  paid_at timestamptz,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS merchant_billing_payments_store_idx
  ON public.merchant_billing_payments(store_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS merchant_billing_payments_status_idx
  ON public.merchant_billing_payments(status, occurred_at DESC);
CREATE INDEX IF NOT EXISTS merchant_billing_payments_subscription_idx
  ON public.merchant_billing_payments(stripe_subscription_id);
ALTER TABLE public.merchant_billing_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.merchant_billing_payments FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.merchant_billing_payments TO service_role;
DROP TRIGGER IF EXISTS merchant_billing_payments_updated_at
  ON public.merchant_billing_payments;
CREATE TRIGGER merchant_billing_payments_updated_at
  BEFORE UPDATE ON public.merchant_billing_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
