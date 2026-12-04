/**
 * Where the two public sources live. They are community services with no SLA, so the address is configuration with a
 * default: it can change without a code change.
 */
export const CNPJ_PRIMARY_BASE_URL_DEFAULT = "https://minhareceita.org";
export const CNPJ_FALLBACK_BASE_URL_DEFAULT = "https://brasilapi.com.br";

export type CnpjBaseUrls = { primary: string; fallback: string };

function clean(value: string | undefined, fallback: string): string {
  return (value?.trim() || fallback).replace(/\/+$/, "");
}

export function cnpjBaseUrls(env: Record<string, string | undefined> = process.env): CnpjBaseUrls {
  return {
    primary: clean(env.CNPJ_PRIMARY_BASE_URL, CNPJ_PRIMARY_BASE_URL_DEFAULT),
    fallback: clean(env.CNPJ_FALLBACK_BASE_URL, CNPJ_FALLBACK_BASE_URL_DEFAULT),
  };
}

/** Limits that keep a burst of cells from hammering a service nobody pays for. */
export const CNPJ_LIMITS = {
  timeoutMs: 10_000,
  attemptsPerSource: 2,
  maxConcurrentPerSource: 2,
  minGapMs: 300,
} as const;
