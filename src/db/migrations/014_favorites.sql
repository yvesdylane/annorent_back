-- Saved listings on the account (issue #45). kind: 'property' = a rentable unit, 'stay' = a hotel property.
CREATE TABLE IF NOT EXISTS public.favorites (
  user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('property', 'stay')),
  target_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, target_id)
);
CREATE INDEX IF NOT EXISTS favorites_user_idx ON public.favorites (user_id, created_at DESC);
