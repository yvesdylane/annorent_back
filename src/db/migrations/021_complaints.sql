-- Reports about a listing or a user, handled by admins (issue #59).
DO $$ BEGIN
  CREATE TYPE complaint_target AS ENUM ('listing', 'user');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE complaint_category AS ENUM ('listing_accuracy', 'payment_dispute', 'conduct', 'safety', 'other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE complaint_status AS ENUM ('open', 'investigating', 'resolved');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.complaints (
  complaint_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.users (user_id) ON DELETE CASCADE,
  target_kind complaint_target NOT NULL,
  -- A home is a unit; a hotel is reported as a whole (its property).
  unit_id uuid REFERENCES public.rentable_units (unit_id) ON DELETE SET NULL,
  property_id uuid REFERENCES public.properties (property_id) ON DELETE SET NULL,
  -- Who the report is about: the listing's owner, or the reported user.
  against_user_id uuid NOT NULL REFERENCES public.users (user_id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings (booking_id) ON DELETE SET NULL,
  visit_id uuid REFERENCES public.property_visits (visit_id) ON DELETE SET NULL,
  category complaint_category NOT NULL,
  message text NOT NULL,
  status complaint_status NOT NULL DEFAULT 'open',
  resolution_note text,
  handled_by uuid REFERENCES public.users (user_id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS complaints_status_idx ON public.complaints (status, created_at DESC);
CREATE INDEX IF NOT EXISTS complaints_reporter_idx ON public.complaints (reporter_id);
