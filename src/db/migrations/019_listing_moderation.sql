-- Listing moderation; owners can list before verification (issue #55).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'listing_review_status') THEN
    CREATE TYPE listing_review_status AS ENUM ('pending_review', 'approved', 'changes_requested', 'rejected');
  END IF;
END$$;

-- Existing listings were published before moderation: they count as approved.
ALTER TABLE public.rentable_units ADD COLUMN IF NOT EXISTS review_status listing_review_status NOT NULL DEFAULT 'approved';
ALTER TABLE public.rentable_units ALTER COLUMN review_status SET DEFAULT 'pending_review';
ALTER TABLE public.rentable_units ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE public.rentable_units ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE public.rentable_units ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.users(user_id) ON DELETE SET NULL;
ALTER TABLE public.rentable_units ADD COLUMN IF NOT EXISTS submitted_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS review_status listing_review_status NOT NULL DEFAULT 'approved';
ALTER TABLE public.properties ALTER COLUMN review_status SET DEFAULT 'pending_review';
ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.users(user_id) ON DELETE SET NULL;
ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS submitted_at timestamptz NOT NULL DEFAULT now();

-- Revoking an owner hides their listings (used by the admin users work).
ALTER TYPE verification_status ADD VALUE IF NOT EXISTS 'revoked';
