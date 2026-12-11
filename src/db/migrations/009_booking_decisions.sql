-- Hosts confirm or decline booking requests (issue #24).
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'declined';
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS decided_at timestamptz;
