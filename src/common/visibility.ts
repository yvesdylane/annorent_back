/**
 * Who else can see a listing (issue #55). One rule for every public read and
 * for anything a guest can do with a listing (book, ask, visit, save):
 * - the owner's business account is verified (not pending or revoked) and the
 *   owner isn't suspended (issue #57), and
 * - the listing was approved by an admin: a home (unit in a building) on its
 *   own, a hotel room through its hotel.
 *
 * The fragments expect the aliases `ru` (rentable_units), `p` (properties) and
 * `ba` (business_accounts, joined on p.account_id).
 */
export const OWNER_VERIFIED = `(ba.verification_status = 'verified' AND NOT EXISTS (SELECT 1 FROM public.users su WHERE su.user_id = ba.user_id AND su.suspended_at IS NOT NULL))`;

export const PROPERTY_VISIBLE = `(${OWNER_VERIFIED} AND (p.property_type <> 'hotel' OR p.review_status = 'approved'))`;

export const UNIT_VISIBLE = `(${OWNER_VERIFIED} AND CASE WHEN p.property_type = 'hotel' THEN p.review_status = 'approved' ELSE ru.review_status = 'approved' END)`;

/** Joins the business account for the fragments above (needs `p`). */
export const BA_JOIN = `JOIN public.business_accounts ba ON ba.account_id = p.account_id`;
