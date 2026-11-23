/**
 * One-time (resumable) full-history backfill -> data/raw/*.json + data/meta.json.
 *
 *   tsx pipeline/bootstrap.ts [--method=dump|api] [--root=<dir>]
 *
 * Preferred method: Jolpica's free CSV database dump (no account needed, delayed ~14 days), then topped up
 * through the API via sync(). Fallback: pure API bootstrap (laps led for Max only). Dumps are untrusted data:
 * they are saved in a fresh directory under .cache/dumps/, read into memory and parsed by our own code only.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import type { Meta } from '../src/lib/types.js';
import { MAX_ID, type DCuratedStat, type DLapsLed, type DRace, type Dataset } from './dataset.js';
import { REPO_ROOT, loadMeta, saveMeta, writeDataset } from './io.js';
import { JolpicaClient, USER_AGENT } from './jolpica.js';
import {
  cmpSR,
  normConstructor,
  normConstructorStandings,
  normDriver,
  normDriverStandings,
  normQualifying,
  normRace,
  normResults,
  normSprints,
  normalizeDump,
  parseCsv,
  type DumpTables,
} from './normalize.js';
import { fetchLapsLed, sync } from './sync.js';

export const DUMP_INFO_URL = 'https://api.jolpi.ca/data/dumps/download/';
const MAX_ENTRY_BYTES = 400 * 1024 * 1024;
const TABLES = ['circuit', 'driver', 'driverchampionship', 'lap', 'round', 'roundentry', 'season', 'session', 'sessionentry', 'team', 'teamchampionship', 'teamdriver'] as const;

/** Minimal zip reader (stored/deflate). Entries are returned in memory keyed by basename; nothing is written to disk. */
export function readZip(buf: Buffer, wanted: (name: string) => boolean): Map<string, Buffer> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    const base = name.split('/').pop()!;
    if (!wanted(base)) continue;
    if (usize > MAX_ENTRY_BYTES) throw new Error(`zip entry too large: ${name}`);
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES }) : null;
    if (!data) throw new Error(`unsupported zip method ${method}`);
    out.set(base, data);
  }
  return out;
}

export interface BootstrapOptions {
  root?: string;
  method?: 'dump' | 'api';
  now?: Date;
  log?: (s: string) => void;
  client?: JolpicaClient;
}

async function loadCurated(root: string): Promise<DCuratedStat[]> {
  try {
    return JSON.parse(await readFile(path.join(root, 'seed/curated.json'), 'utf8'));
  } catch {
    return [];
  }
}

async function downloadDump(root: string, log: (s: string) => void) {
  const info: any = await (await fetch(DUMP_INFO_URL, { headers: { 'User-Agent': USER_AGENT } })).json();
  const dump = info?.delayed_dumps?.csv;
  if (!dump?.download_url) throw new Error('no delayed CSV dump advertised');
  log(`dump: uploaded_at ${dump.uploaded_at}, ${dump.file_size} bytes`);
  const dir = path.join(root, '.cache', 'dumps', `${new Date().toISOString().replace(/[:.]/g, '-')}-${String(dump.file_hash).slice(0, 8)}`);
  await mkdir(dir, { recursive: true });
  const res = await fetch(dump.download_url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' });
  if (!res.ok) throw new Error(`dump download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const sha = createHash('sha256').update(buf).digest('hex');
  if (sha !== dump.file_hash) throw new Error(`dump hash mismatch (${sha} != ${dump.file_hash})`);
  await writeFile(path.join(dir, 'dump.zip'), buf);
  const files = readZip(buf, (n) => /^formula_one_[a-z]+\.csv$/.test(n));
  const tables = {} as DumpTables;
  for (const t of TABLES) {
    const f = files.get(`formula_one_${t}.csv`);
    if (!f) throw new Error(`dump is missing table ${t}`);
    tables[t] = parseCsv(f.toString('utf8'));
  }
  return { tables, uploadedAt: String(dump.uploaded_at), dir };
}

export async function bootstrapFromDump(opts: BootstrapOptions & { client: JolpicaClient; now: Date; log: (s: string) => void }) {
  const { client, now, log } = opts;
  const root = opts.root ?? REPO_ROOT;
  const { tables, uploadedAt, dir } = await downloadDump(root, log);
  const d = normalizeDump(tables);
  log(`dump parsed: ${d.races.length} races, ${d.results.length} results; last race ${JSON.stringify(d.diagnostics.lastRace)}`);
  log(`dump: ${d.diagnostics.racesWithoutLapPositions.length} 1996+ races without lap-position data`);
  const base: Dataset = {
    races: d.races,
    schedule: [],
    drivers: d.drivers,
    constructors: d.constructors,
    results: d.results,
    sprints: d.sprints,
    qualifying: d.qualifying,
    lapsLed: d.lapsLed,
    lapsLedCoverage: 'all-drivers',
    lapsLedFromSeason: 1996,
    derivedFastestLaps: d.derivedFastestLaps,
    driverStandings: d.driverStandings,
    constructorStandings: d.constructorStandings,
    curated: await loadCurated(root),
  };
  const r = await sync(base, { now, client, log });
  log(`top-up via API: ${r.changed.length} rounds changed`);
  return { dataset: r.dataset, info: { uploadedAt, dir, diagnostics: d.diagnostics } };
}

export async function bootstrapFromApi(opts: BootstrapOptions & { client: JolpicaClient; now: Date; log: (s: string) => void }): Promise<Dataset> {
  const { client, log } = opts;
  const root = opts.root ?? REPO_ROOT;
  const ds: Dataset = {
    races: [], schedule: [], drivers: {}, constructors: {}, results: [], sprints: [], qualifying: [], lapsLed: [],
    lapsLedCoverage: 'max-only', lapsLedFromSeason: 1996, derivedFastestLaps: [], driverStandings: [], constructorStandings: [],
    curated: await loadCurated(root),
  };
  for (const d of (await client.getAll('drivers')).DriverTable?.Drivers ?? []) ds.drivers[d.driverId] = normDriver(d);
  for (const c of (await client.getAll('constructors')).ConstructorTable?.Constructors ?? []) ds.constructors[c.constructorId] = normConstructor(c);
  log('drivers/constructors done');
  const sprintKeys = new Set<string>();
  for (const race of (await client.getAll('sprint')).RaceTable?.Races ?? []) {
    ds.sprints.push(...normSprints(race));
    sprintKeys.add(`${race.season}|${race.round}`);
  }
  for (const race of (await client.getAll('qualifying')).RaceTable?.Races ?? []) ds.qualifying.push(...normQualifying(race));
  log('sprint/qualifying done');
  for (const race of (await client.getAll('results')).RaceTable?.Races ?? []) {
    ds.races.push(normRace(race, sprintKeys.has(`${race.season}|${race.round}`)));
    ds.results.push(...normResults(race));
  }
  log(`results done: ${ds.races.length} races`);
  const seasons = [...new Set(ds.races.map((r) => r.season))];
  for (const y of seasons) {
    const dl = (await client.getAll(`${y}/driverStandings`)).StandingsTable?.StandingsLists?.[0];
    if (dl) ds.driverStandings.push(...normDriverStandings(dl));
    if (y >= 1958) {
      const cl = (await client.getAll(`${y}/constructorStandings`)).StandingsTable?.StandingsLists?.[0];
      if (cl) ds.constructorStandings.push(...normConstructorStandings(cl));
    }
  }
  log('standings done');
  const maxRaces: DRace[] = ds.races.filter((r) => r.season >= 1996 && ds.results.some((x) => x.season === r.season && x.round === r.round && x.driverId === MAX_ID));
  const laps: DLapsLed[] = [];
  for (const r of maxRaces) {
    const rr = ds.results.filter((x) => x.season === r.season && x.round === r.round);
    laps.push(...(await fetchLapsLed(client, r.season, r.round, rr, 'max-only')));
  }
  ds.lapsLed = laps;
  log(`max laps done: ${maxRaces.length} races`);
  const r = await sync(ds, { now: opts.now, client, log });
  return r.dataset;
}

export async function bootstrap(opts: BootstrapOptions = {}) {
  const root = opts.root ?? REPO_ROOT;
  const log = opts.log ?? ((s: string) => console.log(`[bootstrap ${new Date().toISOString()}] ${s}`));
  const now = opts.now ?? new Date();
  const client = opts.client ?? new JolpicaClient({ cacheDir: path.join(root, '.cache', 'jolpica'), log });
  let method: 'dump' | 'api' = opts.method ?? 'dump';
  let dataset: Dataset;
  let extra: unknown = null;
  if (method === 'dump') {
    try {
      const r = await bootstrapFromDump({ ...opts, root, client, now, log });
      dataset = r.dataset;
      extra = r.info;
    } catch (e) {
      log(`dump bootstrap failed (${(e as Error).message}); falling back to API`);
      method = 'api';
      dataset = await bootstrapFromApi({ ...opts, root, client, now, log });
    }
  } else dataset = await bootstrapFromApi({ ...opts, root, client, now, log });

  dataset.races.sort(cmpSR);
  const written = await writeDataset(dataset, root);
  const last = dataset.races[dataset.races.length - 1];
  const prev = await loadMeta(root);
  const meta: Meta = {
    ...prev,
    schemaVersion: 1,
    lastProcessed: last ? { season: last.season, round: last.round } : null,
    lastChecked: now.toISOString(),
    heartbeat: now.toISOString(),
    source: 'jolpica-f1',
    bootstrapMethod: method,
  };
  await saveMeta(meta, root);
  log(`done (${method}); ${client.requestCount} API requests, ${client.cacheHits} cache hits; wrote ${written.length} files`);
  return { dataset, meta, method, requests: client.requestCount, cacheHits: client.cacheHits, extra };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
  const t0 = Date.now();
  bootstrap({ method: (arg('method') as 'dump' | 'api' | undefined) ?? 'dump', root: arg('root') ? path.resolve(arg('root')!) : undefined })
    .then((r) => console.log(`elapsed ${Math.round((Date.now() - t0) / 1000)}s, requests ${r.requests}`))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
