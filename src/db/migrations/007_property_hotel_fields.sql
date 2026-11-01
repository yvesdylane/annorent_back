-- Add hotel-specific and general rating fields to properties
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS star_rating smallint CHECK (star_rating >= 1 AND star_rating <= 5),
  ADD COLUMN IF NOT EXISTS rating_average numeric(3,2) DEFAULT 0 CHECK (rating_average >= 0 AND rating_average <= 5),
  ADD COLUMN IF NOT EXISTS rating_count integer DEFAULT 0 CHECK (rating_count >= 0),
  ADD COLUMN IF NOT EXISTS amenities jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS check_in_time time,
  ADD COLUMN IF NOT EXISTS check_out_time time,
  ADD COLUMN IF NOT EXISTS policies jsonb DEFAULT '{}'::jsonb;

-- Add index for hotel star rating
CREATE INDEX IF NOT EXISTS idx_properties_star_rating ON public.properties(star_rating) WHERE star_rating IS NOT NULL;
