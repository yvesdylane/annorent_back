import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/databaseService.js';
import { BA_JOIN, PROPERTY_VISIBLE, UNIT_VISIBLE } from '../common/visibility.js';

/** Figures for the admin overview (issue #63). Everything is computed from live tables. */
@Injectable()
export class AdminOverviewService {
  constructor(private readonly db: DatabaseService) {}

  async overview() {
    const [counts, signups, cities, activity] = await Promise.all([this.counts(), this.signups(), this.cities(), this.activity()]);
    return { ...counts, signups_by_month: signups, listings_by_city: cities, activity };
  }

  private async counts() {
    const r = await this.db.query(
      `SELECT
         (SELECT COUNT(*) FROM public.users WHERE role <> 'admin')::int AS users,
         (SELECT COUNT(*) FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id ${BA_JOIN}
            WHERE p.property_type <> 'hotel' AND ${UNIT_VISIBLE})::int
           + (SELECT COUNT(*) FROM public.properties p ${BA_JOIN} WHERE p.property_type = 'hotel' AND ${PROPERTY_VISIBLE})::int AS active_listings,
         (SELECT COUNT(*) FROM public.kyc_submissions WHERE status IN ('pending', 'under_review'))::int AS pending_verification,
         (SELECT COUNT(*) FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id
            WHERE p.property_type <> 'hotel' AND ru.review_status = 'pending_review')::int
           + (SELECT COUNT(*) FROM public.properties WHERE property_type = 'hotel' AND review_status = 'pending_review')::int AS pending_moderation,
         (SELECT COUNT(*) FROM public.complaints WHERE status <> 'resolved')::int AS open_complaints`,
    );
    return r.rows[0];
  }

  /** The last six calendar months, oldest first, months without sign-ups included. */
  private async signups() {
    const r = await this.db.query(
      `SELECT to_char(m.month, 'YYYY-MM') AS month, COUNT(u.user_id)::int AS count
       FROM generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') AS m(month)
       LEFT JOIN public.users u ON u.role <> 'admin' AND date_trunc('month', u.created_at) = m.month
       GROUP BY m.month ORDER BY m.month`,
    );
    return r.rows;
  }

  private async cities() {
    const r = await this.db.query(
      `SELECT city, COUNT(*)::int AS count FROM (
         SELECT p.city FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id ${BA_JOIN}
           WHERE p.property_type <> 'hotel' AND ${UNIT_VISIBLE}
         UNION ALL
         SELECT p.city FROM public.properties p ${BA_JOIN} WHERE p.property_type = 'hotel' AND ${PROPERTY_VISIBLE}
       ) l
       GROUP BY city ORDER BY count DESC, city LIMIT 8`,
    );
    return r.rows;
  }

  /** Latest events across the platform: who did what, on what. */
  private async activity() {
    const r = await this.db.query(
      `SELECT * FROM (
         SELECT u.created_at AS at, u.name AS actor, 'joined Annorent' AS action, '' AS target
           FROM public.users u WHERE u.role <> 'admin'
         UNION ALL
         SELECT k.submitted_at, u.name, 'submitted verification documents', ''
           FROM public.kyc_submissions k JOIN public.users u ON u.user_id = k.user_id WHERE k.submitted_at IS NOT NULL
         UNION ALL
         SELECT ru.submitted_at, ou.name, 'submitted for review', ru.name || ' · ' || p.name
           FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id
           ${BA_JOIN} JOIN public.users ou ON ou.user_id = ba.user_id
           WHERE p.property_type <> 'hotel' AND ru.submitted_at IS NOT NULL
         UNION ALL
         SELECT p.submitted_at, ou.name, 'submitted for review', p.name
           FROM public.properties p ${BA_JOIN} JOIN public.users ou ON ou.user_id = ba.user_id
           WHERE p.property_type = 'hotel' AND p.submitted_at IS NOT NULL
         UNION ALL
         SELECT ru.reviewed_at, COALESCE(au.name, 'An administrator'),
                CASE ru.review_status WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected' ELSE 'asked for changes to' END,
                ru.name || ' · ' || p.name
           FROM public.rentable_units ru JOIN public.properties p ON p.property_id = ru.property_id
           LEFT JOIN public.users au ON au.user_id = ru.reviewed_by
           WHERE p.property_type <> 'hotel' AND ru.reviewed_at IS NOT NULL AND ru.review_status <> 'pending_review'
         UNION ALL
         SELECT p.reviewed_at, COALESCE(au.name, 'An administrator'),
                CASE p.review_status WHEN 'approved' THEN 'approved' WHEN 'rejected' THEN 'rejected' ELSE 'asked for changes to' END,
                p.name
           FROM public.properties p LEFT JOIN public.users au ON au.user_id = p.reviewed_by
           WHERE p.property_type = 'hotel' AND p.reviewed_at IS NOT NULL AND p.review_status <> 'pending_review'
         UNION ALL
         SELECT b.created_at, gu.name, 'requested a booking at', p.name
           FROM public.bookings b JOIN public.users gu ON gu.user_id = b.user_id
           JOIN public.rentable_units ru ON ru.unit_id = b.unit_id JOIN public.properties p ON p.property_id = ru.property_id
         UNION ALL
         SELECT c.created_at, ru2.name,
                CASE c.target_kind WHEN 'listing' THEN 'reported a listing' ELSE 'reported' END,
                CASE c.target_kind WHEN 'listing' THEN COALESCE(lu.name || ' · ' || lp.name, hp.name, '') ELSE au2.name END
           FROM public.complaints c JOIN public.users ru2 ON ru2.user_id = c.reporter_id
           JOIN public.users au2 ON au2.user_id = c.against_user_id
           LEFT JOIN public.rentable_units lu ON lu.unit_id = c.unit_id LEFT JOIN public.properties lp ON lp.property_id = lu.property_id
           LEFT JOIN public.properties hp ON hp.property_id = c.property_id
       ) events
       WHERE at IS NOT NULL
       ORDER BY at DESC LIMIT 8`,
    );
    return r.rows;
  }
}
