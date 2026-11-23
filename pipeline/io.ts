/** Disk I/O for the committed dataset (data/raw/*.json, seed/curated.json) and data/meta.json. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Meta } from '../src/lib/types.js';
import { RAW_FILES, type Dataset } from './dataset.js';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const META_FILE = 'data/meta.json';

const stableCmp = (a: any, b: any): number => {
  for (const k of ['season', 'round', 'positionOrder', 'position', 'driverId', 'constructorId']) {
    if (k in a || k in b) {
      const x = a[k] ?? Number.MAX_SAFE_INTEGER;
      const y = b[k] ?? Number.MAX_SAFE_INTEGER;
      if (x !== y) return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    }
  }
  return 0;
};

/** Recursively sort object keys so output is deterministic. */
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

/** Compact JSON, one array element per line for readable diffs, newline at EOF. */
export function stringify(value: unknown): string {
  const v = sortKeys(value);
  if (Array.isArray(v)) return '[\n' + v.map((x) => JSON.stringify(x)).join(',\n') + '\n]\n';
  if (v && typeof v === 'object' && Object.values(v).every((x) => x && typeof x === 'object' && !Array.isArray(x)))
    return '{\n' + Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}:${JSON.stringify(x)}`).join(',\n') + '\n}\n';
  return JSON.stringify(v) + '\n';
}

async function readJson<T>(root: string, rel: string, fallback?: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path.join(root, rel), 'utf8')) as T;
  } catch (e) {
    if (fallback !== undefined && (e as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
    throw e;
  }
}

/** Write only when content changed; returns true if written. */
async function writeIfChanged(root: string, rel: string, content: string): Promise<boolean> {
  const p = path.join(root, rel);
  try {
    if ((await readFile(p, 'utf8')) === content) return false;
  } catch {
    /* new file */
  }
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, content);
  return true;
}

export async function loadDataset(root: string = REPO_ROOT): Promise<Dataset> {
  const F = RAW_FILES;
  const cov = await readJson<{ lapsLedCoverage: Dataset['lapsLedCoverage']; lapsLedFromSeason: number }>(root, F.coverage);
  return {
    races: await readJson(root, F.races),
    schedule: await readJson(root, F.schedule),
    drivers: await readJson(root, F.drivers),
    constructors: await readJson(root, F.constructors),
    results: await readJson(root, F.results),
    sprints: await readJson(root, F.sprints),
    qualifying: await readJson(root, F.qualifying),
    lapsLed: await readJson(root, F.lapsLed),
    lapsLedCoverage: cov.lapsLedCoverage,
    lapsLedFromSeason: cov.lapsLedFromSeason,
    derivedFastestLaps: await readJson(root, F.derivedFastestLaps, []),
    driverStandings: await readJson(root, F.driverStandings),
    constructorStandings: await readJson(root, F.constructorStandings),
    curated: await readJson(root, F.curated, []),
  };
}

export async function saveDataset(ds: Dataset, root: string = REPO_ROOT): Promise<void> {
  await writeDataset(ds, root);
}

/** Same as saveDataset but returns the list of relative files actually (re)written. */
export async function writeDataset(ds: Dataset, root: string = REPO_ROOT): Promise<string[]> {
  const F = RAW_FILES;
  const sorted = <T extends object>(a: T[]) => [...a].sort(stableCmp);
  const sortedRecord = <T>(r: Record<string, T>) => Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const files: [string, unknown][] = [
    [F.races, sorted(ds.races)],
    [F.schedule, sorted(ds.schedule)],
    [F.drivers, sortedRecord(ds.drivers)],
    [F.constructors, sortedRecord(ds.constructors)],
    [F.results, sorted(ds.results)],
    [F.sprints, sorted(ds.sprints)],
    [F.qualifying, sorted(ds.qualifying)],
    [F.lapsLed, [...ds.lapsLed].sort((a, b) => a.season - b.season || a.round - b.round || b.lapsLed - a.lapsLed || a.driverId.localeCompare(b.driverId))],
    [F.derivedFastestLaps, sorted(ds.derivedFastestLaps)],
    [F.driverStandings, [...ds.driverStandings].sort((a, b) => a.season - b.season || (a.position ?? 1e9) - (b.position ?? 1e9) || a.driverId.localeCompare(b.driverId))],
    [F.constructorStandings, [...ds.constructorStandings].sort((a, b) => a.season - b.season || (a.position ?? 1e9) - (b.position ?? 1e9) || a.constructorId.localeCompare(b.constructorId))],
    [F.coverage, { lapsLedCoverage: ds.lapsLedCoverage, lapsLedFromSeason: ds.lapsLedFromSeason }],
  ];
  // curated is owned by seed/curated.json; only (re)write it if the caller changed it.
  files.push([F.curated, [...ds.curated].sort((a, b) => a.key.localeCompare(b.key))]);
  const written: string[] = [];
  for (const [rel, val] of files) if (await writeIfChanged(root, rel, stringify(val))) written.push(rel);
  return written;
}

export async function loadMeta(root: string = REPO_ROOT): Promise<Meta> {
  return readJson<Meta>(root, META_FILE, {
    schemaVersion: 1,
    lastProcessed: null,
    lastChecked: new Date(0).toISOString(),
    heartbeat: null,
    source: 'jolpica-f1',
    bootstrapMethod: null,
  });
}

export async function saveMeta(meta: Meta, root: string = REPO_ROOT): Promise<boolean> {
  return writeIfChanged(root, META_FILE, JSON.stringify(sortKeys(meta), null, 2) + '\n');
}
