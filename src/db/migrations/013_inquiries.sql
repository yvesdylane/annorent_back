-- Guests ask owners about a listing; owners reply (issue #43).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'inquiry_status') THEN
    CREATE TYPE inquiry_status AS ENUM ('new', 'replied', 'closed');
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS public.inquiries (
  inquiry_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES public.properties(property_id) ON DELETE CASCADE,
  unit_id uuid REFERENCES public.rentable_units(unit_id) ON DELETE SET NULL,
  message text NOT NULL,
  contact_phone text,
  status inquiry_status NOT NULL DEFAULT 'new',
  reply text,
  replied_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inquiries_user_idx ON public.inquiries (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inquiries_property_idx ON public.inquiries (property_id, created_at DESC);
