import { publicSlugFromSourceIdentifier } from "@/lib/leads/identity";

/**
 * A public profile URL, and only that: optional protocol, optional subdomain
 * ("www", "br", "mobile"), then `linkedin.com/in/<something>`. Anchored at the
 * start so "https://other.site/?u=linkedin.com/in/x" does not pass.
 *
 * `publicSlugFromSourceIdentifier` alone would read any bare word ("pendente",
 * "Maria") as a slug, which the connection check must call "not verifiable".
 */
const PROFILE_URL = /^(?:https?:\/\/)?(?:[a-z]+\.)?linkedin\.com\/in\/[^/?#\s]+/i;

/**
 * The slug of a public LinkedIn profile URL (lowercase, decoded), or null when
 * the value is not one: empty, free text, a bare slug, Sales Navigator,
 * Recruiter, a member URN, a company page. One normalization for both sides of
 * the comparison: the cell and the connection list.
 */
export function connectionSlug(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text || !PROFILE_URL.test(text)) return null;
  return publicSlugFromSourceIdentifier(text);
}
