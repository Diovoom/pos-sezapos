-- Provider submissions and idempotency claims must be written only by the
-- server. Store-scoped read policies remain unchanged for existing history.
REVOKE ALL ON TABLE public.sms_send_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sms_send_log TO authenticated;
GRANT ALL ON TABLE public.sms_send_log TO service_role;
ALTER TABLE public.sms_send_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sms_send_log_insert_store ON public.sms_send_log;
DROP POLICY IF EXISTS sms_send_log_update_store ON public.sms_send_log;
-- Restore the durable uniqueness constraint missing from the live schema.
-- PostgreSQL rejects the migration rather than silently removing duplicates.
CREATE UNIQUE INDEX IF NOT EXISTS sms_send_log_idem_idx
  ON public.sms_send_log (store_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
NOTIFY pgrst, 'reload schema';
