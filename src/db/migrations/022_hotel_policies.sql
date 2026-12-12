-- Hotel check-in/out times and house rules, shown on the public hotel page (issue #65).
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS check_in_from text,
  ADD COLUMN IF NOT EXISTS check_out_by text,
  ADD COLUMN IF NOT EXISTS house_rules text[] NOT NULL DEFAULT '{}';
