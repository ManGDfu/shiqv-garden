-- Real PostgreSQL authorization checks. All fixtures are rolled back.
BEGIN;
SELECT set_config('request.jwt.claim.sub', 'shiqu-verification-owner-a', true);
INSERT INTO public.shiqu_saves(owner_id,version,payload)
VALUES ('shiqu-verification-owner-a',1,'{"verification":true}');
SELECT set_config('request.jwt.claim.sub', 'shiqu-verification-owner-b', true);
INSERT INTO public.shiqu_saves(owner_id,version,payload)
VALUES ('shiqu-verification-owner-b',1,'{"verification":true}');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'shiqu-verification-owner-a', true);
DO $$
DECLARE affected integer;
BEGIN
  IF (SELECT count(*) FROM public.shiqu_saves WHERE owner_id='shiqu-verification-owner-a') <> 1 THEN
    RAISE EXCEPTION 'Own save must be readable';
  END IF;
  IF EXISTS(SELECT 1 FROM public.shiqu_saves WHERE owner_id='shiqu-verification-owner-b') THEN
    RAISE EXCEPTION 'Other users save must be invisible';
  END IF;
  UPDATE public.shiqu_saves SET version=2,payload='{"changed":true}'
    WHERE owner_id='shiqu-verification-owner-b' AND version=1;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected <> 0 THEN RAISE EXCEPTION 'Other users save must not be writable'; END IF;
  BEGIN
    INSERT INTO public.shiqu_saves(owner_id,version,payload)
      VALUES ('shiqu-verification-owner-b',1,'{}');
    RAISE EXCEPTION 'Spoofing an owner must fail';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE public.shiqu_saves SET version=2,payload='{"changed":true}'
    WHERE owner_id='shiqu-verification-owner-a' AND version=1;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected <> 1 THEN RAISE EXCEPTION 'Own CAS update must succeed'; END IF;
  UPDATE public.shiqu_saves SET version=2,payload='{"stale":true}'
    WHERE owner_id='shiqu-verification-owner-a' AND version=1;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected <> 0 THEN RAISE EXCEPTION 'Stale CAS update must not overwrite'; END IF;
  BEGIN
    UPDATE public.shiqu_saves SET version=4 WHERE owner_id='shiqu-verification-owner-a';
    RAISE EXCEPTION 'Skipping cloud versions must fail';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    DELETE FROM public.shiqu_saves WHERE owner_id='shiqu-verification-owner-a';
    RAISE EXCEPTION 'Players must not have deletion privilege';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.shiqu_saves;
    RAISE EXCEPTION 'Anonymous reads must fail';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.shiqu_saves(owner_id,version,payload)
      VALUES ('shiqu-verification-owner-a',1,'{}');
    RAISE EXCEPTION 'Anonymous writes must fail';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
ROLLBACK;
SELECT 'passed: own read/write, owner isolation, anonymous denial, CAS, version guard; fixtures rolled back' AS verification;
