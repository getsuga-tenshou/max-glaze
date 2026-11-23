/**
 * Minimal Jolpica-F1 (Ergast-compatible) client: throttling, hourly budget, retry/backoff,
 * auto-pagination and an optional on-disk response cache (so a bootstrap can resume).
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const JOLPICA_BASE = 'https://api.jolpi.ca/ergast/f1/';
export const USER_AGENT = 'max-glaze-stats/1.0';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type MRData = any;

export interface JolpicaOptions {
  baseUrl?: string;
  /** If set, successful responses are cached here (keyed by URL) and re-used. */
  cacheDir?: string;
  fetchImpl?: typeof fetch;
  /** Minimum gap between requests (default 400ms => <= 2.5 req/s). */
  minIntervalMs?: number;
  /** Max requests in any rolling hour (default 450). */
  hourlyBudget?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (s: string) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class JolpicaError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Keys of MRData tables whose arrays are merged across pages. */
const LIST_KEYS = ['Races', 'Drivers', 'Constructors', 'Circuits', 'Seasons', 'Statuses', 'StandingsLists'];

function identityOf(item: Record<string, unknown>): string {
  return [item.season, item.round, item.number].map((x) => String(x ?? '')).join('|');
}

/** Merge a page into an accumulator: top-level lists are concatenated; list items sharing an identity
 *  (e.g. the same Race split over two pages) have their nested arrays concatenated. */
function mergeInto(acc: Record<string, any>, page: Record<string, any>) {
  for (const [k, v] of Object.entries(page)) {
    if (LIST_KEYS.includes(k) && Array.isArray(v)) {
      const list: any[] = (acc[k] ??= []);
      for (const item of v) {
        const last = list[list.length - 1];
        const idKeyed = k === 'Races' || k === 'StandingsLists';
        if (idKeyed && last && identityOf(last) === identityOf(item)) {
          for (const [ik, iv] of Object.entries(item)) {
            if (Array.isArray(iv)) last[ik] = [...(last[ik] ?? []), ...iv];
          }
        } else list.push(item);
      }
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      mergeInto((acc[k] ??= {}), v);
    } else if (!(k in acc)) acc[k] = v;
  }
}

export class JolpicaClient {
  readonly requestLog: number[] = [];
  requestCount = 0;
  cacheHits = 0;
  private readonly o: Required<Omit<JolpicaOptions, 'cacheDir'>> & { cacheDir?: string };
  private lastAt = 0;

  constructor(opts: JolpicaOptions = {}) {
    this.o = {
      baseUrl: opts.baseUrl ?? JOLPICA_BASE,
      cacheDir: opts.cacheDir,
      fetchImpl: opts.fetchImpl ?? fetch,
      minIntervalMs: opts.minIntervalMs ?? 400,
      hourlyBudget: opts.hourlyBudget ?? 450,
      maxRetries: opts.maxRetries ?? 5,
      baseBackoffMs: opts.baseBackoffMs ?? 1500,
      sleep: opts.sleep ?? defaultSleep,
      now: opts.now ?? Date.now,
      log: opts.log ?? (() => {}),
    };
  }

  url(p: string, params: Record<string, string | number | undefined> = {}): string {
    let rel = p.replace(/^\/+/, '');
    if (!rel.endsWith('.json')) rel += '.json';
    const u = new URL(rel, this.o.baseUrl);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, String(v));
    return u.toString();
  }

  private async throttle() {
    const { now, sleep, minIntervalMs, hourlyBudget, log } = this.o;
    const hour = 3_600_000;
    for (;;) {
      const t = now();
      while (this.requestLog.length && t - this.requestLog[0] >= hour) this.requestLog.shift();
      if (this.requestLog.length >= hourlyBudget) {
        const wait = hour - (t - this.requestLog[0]) + 1000;
        log(`hourly budget (${hourlyBudget}) reached; waiting ${Math.ceil(wait / 1000)}s`);
        await sleep(wait);
        continue;
      }
      const gap = this.lastAt + minIntervalMs - t;
      if (gap > 0) await sleep(gap);
      this.lastAt = now();
      this.requestLog.push(this.lastAt);
      this.requestCount++;
      return;
    }
  }

  private cachePath(url: string) {
    const h = createHash('sha1').update(url).digest('hex');
    return path.join(this.o.cacheDir!, h.slice(0, 2), `${h}.json`);
  }

  /** GET one page; returns the MRData object. */
  async get(p: string, params: Record<string, string | number | undefined> = {}): Promise<MRData> {
    const url = this.url(p, params);
    if (this.o.cacheDir) {
      try {
        const txt = await readFile(this.cachePath(url), 'utf8');
        this.cacheHits++;
        return JSON.parse(txt).MRData;
      } catch {
        /* miss */
      }
    }
    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.o.maxRetries; attempt++) {
      await this.throttle();
      let res: Response;
      try {
        res = await this.o.fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
      } catch (e) {
        lastErr = e;
        await this.o.sleep(this.o.baseBackoffMs * 2 ** attempt);
        continue;
      }
      if (res.ok) {
        const text = await res.text();
        let body: any;
        try {
          body = JSON.parse(text);
        } catch (e) {
          lastErr = e;
          await this.o.sleep(this.o.baseBackoffMs * 2 ** attempt);
          continue;
        }
        if (this.o.cacheDir) {
          const cp = this.cachePath(url);
          await mkdir(path.dirname(cp), { recursive: true });
          await writeFile(cp, text);
        }
        return body.MRData;
      }
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after'));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : this.o.baseBackoffMs * 2 ** attempt;
        this.o.log(`HTTP ${res.status} for ${url}; retry in ${Math.round(wait)}ms`);
        lastErr = new JolpicaError(`HTTP ${res.status}`, res.status);
        await this.o.sleep(wait);
        continue;
      }
      throw new JolpicaError(`HTTP ${res.status} for ${url}`, res.status);
    }
    throw new JolpicaError(`giving up on ${url}: ${String((lastErr as Error)?.message ?? lastErr)}`);
  }

  /** GET every page (limit=100, offset) and return one merged MRData. */
  async getAll(p: string, params: Record<string, string | number | undefined> = {}): Promise<MRData> {
    const limit = 100;
    const merged: Record<string, any> = {};
    let offset = 0;
    for (;;) {
      const page = await this.get(p, { ...params, limit, offset });
      mergeInto(merged, page);
      const total = Number(page.total ?? 0);
      offset += limit;
      if (offset >= total) break;
    }
    return merged;
  }
}
