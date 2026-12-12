-- Admin account management (issue #57): suspension and last activity.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz,
  ADD COLUMN IF NOT EXISTS suspension_reason text,
  ADD COLUMN IF NOT EXISTS suspended_by uuid REFERENCES public.users (user_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_active_at timestamptz;

-- Why an owner's verification was withdrawn, shown to them.
ALTER TABLE public.business_accounts
  ADD COLUMN IF NOT EXISTS revocation_reason text;
