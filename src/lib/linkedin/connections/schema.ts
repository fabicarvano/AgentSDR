import { index, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organizations } from "@/lib/auth/schema";
import { linkedInAccounts } from "@/lib/linkedin/schema";

/**
 * The people who are 1st-degree connections of a linked LinkedIn account:
 * only the profile slug (see connectionSlug) and the stamps the sync needs.
 * It is not the "Connection" table, which feeds the Messages tab. Filled by
 * src/lib/linkedin/connections/ from Unipile; read by the "1st connection"
 * Table function. Built by scripts/create-linkedin-account-connections.ts;
 * scoped by organization in src/lib/tenancy/registry.ts.
 */
export const linkedinAccountConnections = pgTable(
  "linkedin_account_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    linkedinAccountId: text("linkedin_account_id")
      .notNull()
      .references(() => linkedInAccounts.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** The start of the last pass that saw this slug. */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    /** Passes in a row that did not see it; removed at 2 (the cursor can shift during a long pass). */
    missedRuns: smallint("missed_runs").notNull().default(0),
  },
  (table) => [
    uniqueIndex("linkedin_account_connections_account_slug_uq").on(table.linkedinAccountId, table.slug),
    index("linkedin_account_connections_organization_idx").on(table.organizationId),
  ],
);
