-- Rental agreements for homes (issue #67): terms, and who cancelled or ended them.
ALTER TABLE public.agreements
  ADD COLUMN IF NOT EXISTS terms text,
  ADD COLUMN IF NOT EXISTS visit_id uuid REFERENCES public.property_visits (visit_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancelled_by text CHECK (cancelled_by IN ('owner', 'tenant')),
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS ended_by text CHECK (ended_by IN ('owner', 'tenant')),
  ADD COLUMN IF NOT EXISTS ended_at timestamptz;

-- One proposed or active agreement per home at a time.
CREATE UNIQUE INDEX IF NOT EXISTS agreements_one_open_per_unit
  ON public.agreements (unit_id) WHERE status IN ('proposed', 'active');
