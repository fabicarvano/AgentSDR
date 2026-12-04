import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { SettingsPage } from "@/components/settings/SettingsPage";
import { PlatformConnectPrompt, RequiresPlatform } from "@/components/settings/RequiresPlatform";
import { AccountsClient } from "@/components/linkedin/AccountsClient";
import { ConnectAccountButton, HostedAuthReturn } from "@/components/linkedin/HostedAuth";
import { requirePageOrgContext } from "@/lib/auth/context";
import { runInOrganization } from "@/lib/tenancy/scope";
import { isPlatformConnected } from "@/lib/platform/credentials";
import { loadConnectedAccounts } from "@/lib/linkedin/connectedAccounts.server";
import { channelRules } from "@/lib/channels/rules.server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settingsAccounts.linkedinPage");
  return { title: t("title") };
}

/**
 * The accounts list. Without Unipile connected the list still shows the
 * accounts already saved, so a stuck one can be removed; with none saved it is
 * the usual "Connect Unipile" prompt.
 */
async function Accounts() {
  const ctx = await requirePageOrgContext();
  const [{ accountRows, sentTodayMap, pendingLeadsMap }, rules, unipileConnected] = await runInOrganization(ctx.organizationId, () =>
    Promise.all([loadConnectedAccounts(), channelRules("linkedin"), isPlatformConnected("unipile")]),
  );
  if (!unipileConnected && accountRows.length === 0) return <PlatformConnectPrompt platform="unipile" />;

  return (
    <>
      <Suspense fallback={null}>
        <HostedAuthReturn />
      </Suspense>

      <AccountsClient
        accounts={accountRows}
        sentTodayMap={sentTodayMap}
        pendingLeadsMap={pendingLeadsMap}
        inviteLimits={{ premium: rules.invitesPerDayPremium, free: rules.invitesPerDayFree }}
        unipileConnected={unipileConnected}
      />
    </>
  );
}

export default async function LinkedInAccountsPage() {
  const t = await getTranslations("settingsAccounts.linkedinPage");
  return (
    <SettingsPage
      title={t("title")}
      description={t("description")}
      actions={
        <RequiresPlatform platform="unipile" fallback={null}>
          <ConnectAccountButton />
        </RequiresPlatform>
      }
    >
      <Accounts />
    </SettingsPage>
  );
}
