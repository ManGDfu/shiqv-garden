-- First-time migration. Execute in your own CloudBase PG SQL console.
-- An existing shiqu_saves table makes this transaction fail without deleting it.
BEGIN;

CREATE TABLE public.shiqu_saves (
  owner_id text PRIMARY KEY DEFAULT auth.uid()
    CHECK (length(owner_id) BETWEEN 1 AND 64),
  version integer NOT NULL CHECK (version > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.shiqu_saves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shiqu_saves FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.shiqu_saves FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON TABLE public.shiqu_saves TO authenticated;
GRANT INSERT (owner_id, version, payload) ON public.shiqu_saves TO authenticated;
GRANT UPDATE (version, payload) ON public.shiqu_saves TO authenticated;

CREATE POLICY shiqu_saves_select_own ON public.shiqu_saves
  FOR SELECT TO authenticated
  USING (owner_id = (select auth.uid()));

CREATE POLICY shiqu_saves_insert_own ON public.shiqu_saves
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = (select auth.uid()));

CREATE POLICY shiqu_saves_update_own ON public.shiqu_saves
  FOR UPDATE TO authenticated
  USING (owner_id = (select auth.uid()))
  WITH CHECK (owner_id = (select auth.uid()));

-- The trigger runs with the caller's rights. It cannot bypass RLS and is not a
-- public RPC endpoint. The client never chooses the stored server timestamp.
CREATE FUNCTION public.shiqu_saves_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  IF auth.uid() IS NULL OR NEW.owner_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Cloud save owner does not match the signed-in user'
      USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A new cloud save must start at version 1'
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.owner_id IS DISTINCT FROM OLD.owner_id
     OR NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Cloud save versions must increase by exactly one'
      USING ERRCODE = '23514';
  END IF;
  NEW.updated_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.shiqu_saves_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER shiqu_saves_guard_before_write
  BEFORE INSERT OR UPDATE ON public.shiqu_saves
  FOR EACH ROW EXECUTE FUNCTION public.shiqu_saves_guard();

COMMIT;
