-- Account settings: profile city, notification preferences, business contact details (issue #47).
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS city text;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS notification_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.business_accounts ADD COLUMN IF NOT EXISTS contact_email text;
ALTER TABLE public.business_accounts ADD COLUMN IF NOT EXISTS contact_phone text;
ALTER TABLE public.business_accounts ADD COLUMN IF NOT EXISTS whatsapp text;
ALTER TABLE public.business_accounts ADD COLUMN IF NOT EXISTS city text;
ALTER TABLE public.business_accounts ADD COLUMN IF NOT EXISTS about text;
