import { CNPJ_FIELDS } from "./definition";
import { CNPJ_LIMITS, cnpjBaseUrls, type CnpjBaseUrls } from "./config";

export type CnpjSource = "minhareceita" | "brasilapi";

export type CnpjLookup =
  | { status: "found"; source: CnpjSource; url: string; record: Record<string, unknown> }
  | { status: "notFound"; source: CnpjSource; url: string };

/** Both sources failed in a way that may pass (timeout, network, 429, 5xx). */
export class CnpjUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CnpjUnavailableError";
  }
}

/** The main source refused the request for good (a 4xx other than 404 or 429). The reserve is not asked. */
export class CnpjRejectedError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "CnpjRejectedError";
  }
}

/** At most `maxConcurrent` calls at once and `minGapMs` between the starts of two calls. */
export type Gate = { run<T>(task: () => Promise<T>): Promise<T> };

export function createGate(
  maxConcurrent: number,
  minGapMs: number,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Gate {
  let active = 0;
  let nextStart = 0;
  const waiting: Array<() => void> = [];

  async function acquire(): Promise<void> {
    // A freed slot is handed straight to the next waiter, so the count never goes over the limit.
    if (active >= maxConcurrent) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    const start = Math.max(Date.now(), nextStart);
    nextStart = start + minGapMs;
    const wait = start - Date.now();
    if (wait > 0) await sleep(wait);
  }

  function release(): void {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }

  return {
    async run(task) {
      await acquire();
      try {
        return await task();
      } finally {
        release();
      }
    },
  };
}

const defaultGates: Record<CnpjSource, Gate> = {
  minhareceita: createGate(CNPJ_LIMITS.maxConcurrentPerSource, CNPJ_LIMITS.minGapMs),
  brasilapi: createGate(CNPJ_LIMITS.maxConcurrentPerSource, CNPJ_LIMITS.minGapMs),
};

export type CnpjLookupDeps = {
  fetch?: typeof fetch;
  gates?: Record<CnpjSource, Gate>;
  baseUrls?: CnpjBaseUrls;
  timeoutMs?: number;
  attemptsPerSource?: number;
  /** All the time the lookup may take, both sources together (the cell's own limit). Without it only each attempt is timed. */
  budgetMs?: number;
  signal?: AbortSignal;
};

type Attempt =
  | { kind: "found"; record: Record<string, unknown> }
  | { kind: "notFound" }
  | { kind: "unavailable"; reason: string }
  | { kind: "rejected"; status: number };

const LIST_KEYS = ["cnaes_secundarios", "regime_tributario", "socios"] as const;

/**
 * Both sources answer with the same record. Only the list of partners is renamed (`qsa` → `socios`); every field
 * is present, in the same order, so the two sources give the same object. A missing list is an empty list.
 */
export function toCnpjRecord(body: Record<string, unknown>): Record<string, unknown> {
  const source: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) source[key === "qsa" ? "socios" : key] = value;
  const record: Record<string, unknown> = {};
  for (const field of CNPJ_FIELDS) record[field.key] = source[field.key] ?? null;
  for (const [key, value] of Object.entries(source)) if (!(key in record)) record[key] = value;
  for (const key of LIST_KEYS) if (!Array.isArray(record[key])) record[key] = [];
  // A CNPJ is text: a service that sent it as a number would have lost the leading zeros.
  if (record.cnpj !== null) record.cnpj = String(record.cnpj);
  return record;
}

async function attempt(url: string, deps: Required<Pick<CnpjLookupDeps, "fetch" | "timeoutMs">> & { signal?: AbortSignal }): Promise<Attempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs);
  const abort = () => controller.abort();
  deps.signal?.addEventListener("abort", abort);
  try {
    const response = await deps.fetch(url, { headers: { Accept: "application/json" }, signal: controller.signal });
    if (response.status === 404) return { kind: "notFound" };
    if (response.status === 429 || response.status >= 500) return { kind: "unavailable", reason: `HTTP ${response.status}` };
    if (!response.ok) return { kind: "rejected", status: response.status };
    const body: unknown = await response.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return { kind: "unavailable", reason: "unreadable answer" };
    return { kind: "found", record: toCnpjRecord(body as Record<string, unknown>) };
  } catch (error) {
    // The caller gave up (the cell timed out or was cancelled): not a failure of the source.
    if (deps.signal?.aborted) throw error;
    return { kind: "unavailable", reason: error instanceof Error && error.name === "AbortError" ? "timeout" : "network error" };
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener("abort", abort);
  }
}

function abortedError(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error("The CNPJ lookup was cancelled");
}

/** `deadline` (epoch ms) is when this source must stop trying, so the next one still has time left. */
async function askSource(source: CnpjSource, url: string, deps: CnpjLookupDeps, deadline: number): Promise<Attempt> {
  const gate = (deps.gates ?? defaultGates)[source];
  const attempts = deps.attemptsPerSource ?? CNPJ_LIMITS.attemptsPerSource;
  const attemptTimeout = deps.timeoutMs ?? CNPJ_LIMITS.timeoutMs;
  let last: Attempt = { kind: "unavailable", reason: "no time left" };
  for (let index = 0; index < attempts; index++) {
    await gate.run(async () => {
      // A cell that was cancelled or timed out while it waited for its turn does not call anyone.
      if (deps.signal?.aborted) throw abortedError(deps.signal);
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        last = { kind: "unavailable", reason: "no time left" };
        return;
      }
      last = await attempt(url, { fetch: deps.fetch ?? fetch, timeoutMs: Math.min(attemptTimeout, remaining), signal: deps.signal });
    });
    if (last.kind !== "unavailable") return last;
  }
  return last;
}

/**
 * Minha Receita first. The BrasilAPI is asked only when the main source times out, cannot be reached, answers 429
 * or a 5xx, after its attempts. A 404 is an answer (the Receita has no such company): the reserve is not asked.
 */
export async function lookupCnpj(cnpj: string, deps: CnpjLookupDeps = {}): Promise<CnpjLookup> {
  const bases = deps.baseUrls ?? cnpjBaseUrls();
  const primaryUrl = `${bases.primary}/${cnpj}`;
  const fallbackUrl = `${bases.fallback}/api/cnpj/v1/${cnpj}`;

  // The main source gets the budget minus one full attempt kept for the reserve (and at least half of it), so a source
  // that hangs still leaves the reserve a chance. Without a budget there is no deadline.
  const attemptTimeout = deps.timeoutMs ?? CNPJ_LIMITS.timeoutMs;
  const start = Date.now();
  const budget = deps.budgetMs ?? Number.POSITIVE_INFINITY;
  const end = start + budget;
  const primaryDeadline = Math.max(start + budget / 2, end - attemptTimeout);
  const primary = await askSource("minhareceita", primaryUrl, deps, primaryDeadline);
  if (primary.kind === "found") return { status: "found", source: "minhareceita", url: primaryUrl, record: primary.record };
  if (primary.kind === "notFound") return { status: "notFound", source: "minhareceita", url: primaryUrl };
  if (primary.kind === "rejected") throw new CnpjRejectedError(`The CNPJ service answered ${primary.status}`, primary.status);

  const reserve = await askSource("brasilapi", fallbackUrl, deps, end);
  if (reserve.kind === "found") return { status: "found", source: "brasilapi", url: fallbackUrl, record: reserve.record };
  if (reserve.kind === "notFound") return { status: "notFound", source: "brasilapi", url: fallbackUrl };
  throw new CnpjUnavailableError(`Both CNPJ sources are unavailable (${primary.reason})`);
}
