-- Admins ask the applicant for more information (issue #51).
ALTER TYPE kyc_status_enum ADD VALUE IF NOT EXISTS 'more_info';
ALTER TABLE public.kyc_submissions ADD COLUMN IF NOT EXISTS info_request text;
