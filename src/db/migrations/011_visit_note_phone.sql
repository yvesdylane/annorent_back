-- The visitor's note and a contact phone for this visit (issue #39).
ALTER TABLE public.property_visits ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE public.property_visits ADD COLUMN IF NOT EXISTS contact_phone text;
