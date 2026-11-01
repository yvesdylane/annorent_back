-- Remove operational/management fields and JSON amenities
ALTER TABLE public.properties
  DROP COLUMN IF EXISTS check_in_time,
  DROP COLUMN IF EXISTS check_out_time,
  DROP COLUMN IF EXISTS policies,
  DROP COLUMN IF EXISTS amenities;

-- Add boolean amenity fields (affect user decisions)
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS has_parking boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_wifi boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_pool boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS near_road boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_security boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_elevator boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_generator boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_water boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pet_friendly boolean NOT NULL DEFAULT false;
