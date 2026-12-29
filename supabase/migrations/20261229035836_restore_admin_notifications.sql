-- Restore missing staff metadata without modifying merchant or Auth records.
CREATE TABLE IF NOT EXISTS public.admin_staff_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  title text,
  department text NOT NULL DEFAULT 'Operations',
  employment_status text NOT NULL DEFAULT 'active'
    CHECK (employment_status IN ('invited','active','inactive')),
  phone text,
  started_on date,
  manager_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notification_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_staff_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_staff_profiles FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_staff_profiles TO service_role;

-- Recover only explicitly saved preference values from existing Admin audit
-- entries. Never turn on a new paid SMS channel during schema installation.
INSERT INTO public.admin_staff_profiles (
  user_id, title, department, employment_status, phone, started_on, notification_preferences
)
SELECT p.id,
  CASE WHEN lower(p.email) = 'admin@sezapos.com' THEN 'Founder & CEO' END,
  CASE WHEN lower(p.email) = 'admin@sezapos.com' THEN 'Executive' ELSE 'Operations' END,
  'active', p.phone, p.created_at::date,
  CASE WHEN jsonb_typeof(h.details->'notification_preferences') = 'object'
    THEN (h.details->'notification_preferences') - 'sms' ELSE '{}'::jsonb END
FROM public.profiles p
JOIN auth.users u ON u.id = p.id
LEFT JOIN LATERAL (
  SELECT a.details FROM public.audit_log a
  WHERE a.actor_id = p.id AND a.action = 'admin.profile.update'
    AND jsonb_typeof(a.details->'notification_preferences') = 'object'
  ORDER BY a.created_at DESC LIMIT 1
) h ON true
WHERE p.status = 'active'
  AND EXISTS (
    SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id
      AND r.role::text IN ('super_admin','operations_admin','support_admin','billing_admin','analyst')
  )
ON CONFLICT (user_id) DO NOTHING;

-- A reservation is created before contacting a provider. The unique key and
-- transaction-scoped channel lock prevent duplicate paid sends and bound alert
-- costs even when several servers handle messages concurrently.
CREATE TABLE IF NOT EXISTS public.admin_notification_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ticket_id uuid REFERENCES public.support_tickets(id) ON DELETE SET NULL,
  event_id uuid NOT NULL,
  event_kind text NOT NULL CHECK (event_kind IN ('urgent_case','live_chat')),
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','failed','delivery_unknown','not_configured')),
  provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(recipient_id,event_id,channel)
);
CREATE INDEX IF NOT EXISTS admin_notification_recipient_created_idx
  ON public.admin_notification_deliveries(recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_notification_channel_created_idx
  ON public.admin_notification_deliveries(channel, created_at DESC);
ALTER TABLE public.admin_notification_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_notification_deliveries FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.admin_notification_deliveries TO service_role;

CREATE OR REPLACE FUNCTION public.claim_admin_support_alert(
  p_recipient_id uuid, p_ticket_id uuid, p_event_id uuid,
  p_event_kind text, p_channel text
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_catalog AS $$
DECLARE claimed_id uuid;
BEGIN
  IF p_event_kind NOT IN ('urgent_case','live_chat') OR p_channel NOT IN ('email','sms') THEN
    RETURN NULL;
  END IF;
  -- Only active support-authorized staff with explicit channel and event opt-in.
  IF NOT EXISTS (
    SELECT 1 FROM public.admin_staff_profiles s
    JOIN public.profiles p ON p.id = s.user_id AND p.status = 'active'
    WHERE s.user_id = p_recipient_id AND s.employment_status = 'active'
      AND s.notification_preferences->p_channel = 'true'::jsonb
      AND s.notification_preferences->(CASE WHEN p_event_kind = 'urgent_case' THEN 'urgent_cases' ELSE 'live_chat' END) = 'true'::jsonb
      AND EXISTS (
        SELECT 1 FROM public.user_roles r WHERE r.user_id = s.user_id
          AND r.role::text IN ('super_admin','operations_admin','support_admin')
      )
  ) THEN RETURN NULL; END IF;
  -- Per-channel cap: no more than 20 SMS or 60 emails per rolling day.
  PERFORM pg_advisory_xact_lock(hashtext('seza-admin-support-alert'), hashtext(p_channel));
  IF (SELECT count(*) FROM public.admin_notification_deliveries
      WHERE channel = p_channel AND created_at > now() - interval '24 hours') >=
      (CASE WHEN p_channel = 'sms' THEN 20 ELSE 60 END)
  THEN RETURN NULL; END IF;
  -- Keep the dashboard live, but avoid a notification storm on active cases.
  IF EXISTS (
    SELECT 1 FROM public.admin_notification_deliveries
    WHERE recipient_id = p_recipient_id AND ticket_id = p_ticket_id AND channel = p_channel
      AND created_at > now() - interval '5 minutes'
  ) THEN RETURN NULL; END IF;
  INSERT INTO public.admin_notification_deliveries(recipient_id,ticket_id,event_id,event_kind,channel)
  VALUES (p_recipient_id,p_ticket_id,p_event_id,p_event_kind,p_channel)
  ON CONFLICT(recipient_id,event_id,channel) DO NOTHING RETURNING id INTO claimed_id;
  RETURN claimed_id;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_admin_support_alert(uuid,uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_admin_support_alert(uuid,uuid,uuid,text,text) TO service_role;
