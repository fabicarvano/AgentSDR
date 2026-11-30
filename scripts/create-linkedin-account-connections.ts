/**
 * The LinkedIn connection lists behind the "1st connection" Table function:
 * one row per (LinkedIn account, profile slug), and the per-account sync state
 * on "LinkedInAccount". Matches src/lib/linkedin/connections/schema.ts and the
 * connectionsSync* columns in src/lib/linkedin/schema.ts; scoped by
 * organization in src/lib/tenancy/registry.ts.
 *
 * Run with:  bun scripts/create-linkedin-account-connections.ts
 * In Docker: docker compose exec app agentsdr-entrypoint bun scripts/create-linkedin-account-connections.ts
 *            (the entrypoint supplies DATABASE_URL for the bundled database)
 *
 * Back the database up first. Additive and re-runnable: every statement is
 * guarded. Uses Bun's built-in PostgreSQL client and no packages, so it also
 * runs inside the Docker image.
 */
import { SQL } from "bun";

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS linkedin_account_connections (
     id uuid NOT NULL DEFAULT gen_random_uuid(),
     organization_id uuid NOT NULL REFERENCES organizations(id),
     linkedin_account_id text NOT NULL REFERENCES "LinkedInAccount"(id) ON DELETE CASCADE,
     slug text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     last_seen_at timestamptz NOT NULL DEFAULT now(),
     missed_runs smallint NOT NULL DEFAULT 0,
     CONSTRAINT linkedin_account_connections_pkey PRIMARY KEY (id)
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS linkedin_account_connections_account_slug_uq
     ON linkedin_account_connections (linkedin_account_id, slug)`,
  `CREATE INDEX IF NOT EXISTS linkedin_account_connections_organization_idx
     ON linkedin_account_connections (organization_id)`,
  `ALTER TABLE "LinkedInAccount" ADD COLUMN IF NOT EXISTS "connectionsSyncStatus" text NOT NULL DEFAULT 'not_requested'`,
  `ALTER TABLE "LinkedInAccount" ADD COLUMN IF NOT EXISTS "connectionsSyncCursor" text`,
  `ALTER TABLE "LinkedInAccount" ADD COLUMN IF NOT EXISTS "connectionsSyncFailures" integer NOT NULL DEFAULT 0`,
  `ALTER TABLE "LinkedInAccount" ADD COLUMN IF NOT EXISTS "connectionsSyncStartedAt" timestamp(3)`,
  `ALTER TABLE "LinkedInAccount" ADD COLUMN IF NOT EXISTS "connectionsSyncedAt" timestamp(3)`,
  `ALTER TABLE "LinkedInAccount" ADD COLUMN IF NOT EXISTS "connectionsSyncNextAt" timestamp(3)`,
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set — check .env.local");
  const sql = new SQL(url, {
    max: 1,
    tls: process.env.DATABASE_SSL === "disable" ? false : { rejectUnauthorized: false },
  });
  try {
    await sql.unsafe("SET lock_timeout = '5s'");
    await sql.unsafe("SET statement_timeout = '2min'");
    for (const statement of STATEMENTS) await sql.unsafe(statement);
    const [{ present }] = await sql`select to_regclass('public.linkedin_account_connections') is not null as present`;
    console.log(`linkedin_account_connections ${present ? "present" : "MISSING"}`);
    if (!present) process.exitCode = 1;
  } finally {
    await sql.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
