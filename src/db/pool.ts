import pg, { Pool } from 'pg';

// Postgres DATE (oid 1082) is a calendar day: keep it as "YYYY-MM-DD" instead of a
// Date at local midnight, which shifts the day depending on the server's time zone.
pg.types.setTypeParser(1082, (value: string) => value);
import { getDatabaseUrl } from '../config/env.js';

export function createDatabasePool(): Pool {
  const connectionString = getDatabaseUrl();
  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });
}
