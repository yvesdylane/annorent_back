-- The tenant's own reference for a payment recorded by the owner (issue #72).
-- provider_reference stays unique for real providers; owner-recorded payments
-- use "owner-recorded:<invoice_id>" there.
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS payer_reference text;

UPDATE public.payments
SET payer_reference = NULLIF(provider_reference, 'Recorded by the owner'),
    provider_reference = 'owner-recorded:' || invoice_id
WHERE platform_commission = 0 AND provider_reference NOT LIKE 'owner-recorded:%'
  AND EXISTS (SELECT 1 FROM public.payment_receipts r WHERE r.payment_id = payments.payment_id AND r.transaction_details ? 'recorded_by');
