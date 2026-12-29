-- Dedicated public-read logos and server-only platform SMS credentials.
-- Existing private product-images and existing merchant SMS rows stay intact.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('store-branding', 'store-branding', true, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'];

-- Public object URLs remain readable, but listing and mutation require a
-- store owner to be able to SELECT the corresponding storage.objects row.
DROP POLICY IF EXISTS seza_branding_owner_select ON storage.objects;
CREATE POLICY seza_branding_owner_select ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'store-branding'
    AND split_part(name, '/', 1) = public.current_store_id()::text
    AND EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.store_id = public.current_store_id()
        AND ur.role = 'owner'::public.app_role)
  );

DROP POLICY IF EXISTS seza_branding_owner_insert ON storage.objects;
CREATE POLICY seza_branding_owner_insert ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'store-branding'
    AND split_part(name, '/', 1) = public.current_store_id()::text
    AND EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.store_id = public.current_store_id()
        AND ur.role = 'owner'::public.app_role)
  );
DROP POLICY IF EXISTS seza_branding_owner_update ON storage.objects;
CREATE POLICY seza_branding_owner_update ON storage.objects
  FOR UPDATE TO authenticated USING (
    bucket_id = 'store-branding'
    AND split_part(name, '/', 1) = public.current_store_id()::text
    AND EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.store_id = public.current_store_id()
        AND ur.role = 'owner'::public.app_role)
  ) WITH CHECK (
    bucket_id = 'store-branding'
    AND split_part(name, '/', 1) = public.current_store_id()::text
    AND EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.store_id = public.current_store_id()
        AND ur.role = 'owner'::public.app_role)
  );
DROP POLICY IF EXISTS seza_branding_owner_delete ON storage.objects;
CREATE POLICY seza_branding_owner_delete ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'store-branding'
    AND split_part(name, '/', 1) = public.current_store_id()::text
    AND EXISTS (SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid() AND ur.store_id = public.current_store_id()
        AND ur.role = 'owner'::public.app_role)
  );

-- Text-message service credentials are privileged operational secrets.
-- The server-side receipt sender keeps service_role access to legacy rows.
REVOKE ALL ON TABLE public.sms_settings FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS sms_settings_manage_store ON public.sms_settings;
DROP POLICY IF EXISTS sms_settings_select_store ON public.sms_settings;
DROP POLICY IF EXISTS sms_settings_upsert_store ON public.sms_settings;
DROP POLICY IF EXISTS sms_settings_update_store ON public.sms_settings;
DROP POLICY IF EXISTS sms_settings_delete_store ON public.sms_settings;

CREATE TABLE IF NOT EXISTS public.platform_sms_settings (
  id text PRIMARY KEY DEFAULT 'global' CHECK (id = 'global'),
  provider text NOT NULL DEFAULT 'twilio',
  credentials jsonb NOT NULL DEFAULT '{}'::jsonb,
  sender_id text,
  default_country text NOT NULL DEFAULT 'US',
  enabled boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.platform_sms_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_sms_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.platform_sms_settings TO service_role;
-- No client SELECT policy: even platform admins access only the validated server handler.

-- Reject newly supplied signed/tokenized logo URLs without changing existing
-- branding values on unrelated store updates. No existing logos are deleted.
CREATE OR REPLACE FUNCTION public.seza_reject_signed_branding_urls()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF (NEW.logo_url IS DISTINCT FROM OLD.logo_url AND
     coalesce(NEW.logo_url, '') ~* '(/object/sign/|[?&](token|access_token|apikey)=)')
    OR (NEW.receipt_logo_url IS DISTINCT FROM OLD.receipt_logo_url AND
     coalesce(NEW.receipt_logo_url, '') ~* '(/object/sign/|[?&](token|access_token|apikey)=)')
  THEN
    RAISE EXCEPTION 'Store logo must use a permanent URL without authentication tokens';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS seza_store_logo_url_guard ON public.stores;
CREATE TRIGGER seza_store_logo_url_guard
BEFORE UPDATE OF logo_url, receipt_logo_url ON public.stores
FOR EACH ROW EXECUTE FUNCTION public.seza_reject_signed_branding_urls();
