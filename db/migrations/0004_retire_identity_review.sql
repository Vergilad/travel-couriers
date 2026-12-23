-- Optional cleanup for existing installations. The app also runs without it.
-- Stop if a decision about pre-existing records is required.
BEGIN;
DO $$
BEGIN
    IF to_regclass('public.verification_requests') IS NOT NULL THEN
        LOCK TABLE public.verification_requests IN ACCESS EXCLUSIVE MODE;
        IF EXISTS (SELECT FROM public.verification_requests) THEN
            RAISE EXCEPTION 'Review legacy records and private uploads before cleanup';
        END IF;
    END IF;
    LOCK TABLE public.profiles IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT FROM public.profiles p
               WHERE to_jsonb(p)->>'identity_verified' = 'true'
                  OR to_jsonb(p)->>'verification_method' IS NOT NULL) THEN
        RAISE EXCEPTION 'Review legacy profile data before cleanup';
    END IF;
END $$;
DROP TABLE IF EXISTS public.verification_requests;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS identity_verified,
                            DROP COLUMN IF EXISTS verification_method;
COMMIT;
