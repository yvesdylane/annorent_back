-- Furnished and available-from on units; number of guests on bookings (issue #53).
ALTER TABLE public.rentable_units ADD COLUMN IF NOT EXISTS furnished boolean NOT NULL DEFAULT false;
ALTER TABLE public.rentable_units ADD COLUMN IF NOT EXISTS available_from date;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS guests integer CHECK (guests IS NULL OR guests BETWEEN 1 AND 20);
