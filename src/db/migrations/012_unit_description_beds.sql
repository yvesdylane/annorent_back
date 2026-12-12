-- A description and a bed description on rentable units, e.g. hotel rooms (issue #41).
ALTER TABLE public.rentable_units ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.rentable_units ADD COLUMN IF NOT EXISTS beds text;
