/** A unit has a published virtual tour (issue #71). Expects `ru`. */
export const HAS_TOUR = `EXISTS (SELECT 1 FROM public.unit_tours ut WHERE ut.unit_id = ru.unit_id AND ut.published_at IS NOT NULL)`;
