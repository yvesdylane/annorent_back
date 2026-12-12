-- Check-in, check-out and host cancellation (issue #49).
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'checked_in';
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS checked_in_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS checked_out_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS cancelled_by text;
