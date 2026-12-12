-- Owners record rent paid to them directly, often in cash (issue #69).
ALTER TYPE payment_method ADD VALUE IF NOT EXISTS 'cash';
