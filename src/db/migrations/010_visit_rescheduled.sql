-- Owners suggest a new time for a property visit (issue #35).
ALTER TYPE visit_status ADD VALUE IF NOT EXISTS 'rescheduled';
