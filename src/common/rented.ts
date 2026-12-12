/**
 * A home with an active rental agreement is rented (issue #67): it leaves
 * public listings and takes no new viewing requests. Derived from agreements,
 * not stored on the unit, so there is one source of truth. Expects `ru`.
 */
export const NOT_RENTED = `NOT EXISTS (SELECT 1 FROM public.agreements ag_r WHERE ag_r.unit_id = ru.unit_id AND ag_r.status = 'active')`;
export const IS_RENTED = `EXISTS (SELECT 1 FROM public.agreements ag_r WHERE ag_r.unit_id = ru.unit_id AND ag_r.status = 'active')`;
