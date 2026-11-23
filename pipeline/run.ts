/** Pipeline CLI: `npm run pipeline [-- --recompute | --heartbeat]`. */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EventsFile, GlazeEvent, Meta, Snapshot } from '../src/lib/types';
import type { Dataset } from './dataset';
import { computeSnapshot } from './compute';
import { detectEvents } from './detect';
import { loadDataset, loadMeta, REPO_ROOT, saveDataset, stringify } from './io';
import { mergeEvents, replayHistory } from './replay';
import { sync as realSync } from './sync';
import type { SyncResult } from './sync';
import { validateAll } from './validate';

export interface RunDeps {
  root?: string;
  now?: Date;
  sync?: (ds: Dataset, opts: { now: Date; log?: (s: string) => void }) => Promise<SyncResult>;
  load?: (root: string) => Promise<Dataset>;
  log?: (s: string) => void;
}

type Ref = { season: number; round: number };
const SNAP = 'data/snapshot.json';
const EVENTS = 'data/events.json';
const cmp = (a: Ref, b: Ref) => a.season - b.season || a.round - b.round;
const key = (r: Ref) => `${r.season}-${r.round}`;

async function readOpt<T>(root: string, rel: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path.join(root, rel), 'utf8')) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

/** Write all files to temp names first, then rename into place. */
async function writeAtomic(root: string, files: [string, string][]): Promise<void> {
  const tmps: [string, string][] = [];
  try {
    for (const [rel, content] of files) {
      const dest = path.join(root, rel);
      await mkdir(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.tmp-${process.pid}`;
      await writeFile(tmp, content);
      tmps.push([tmp, dest]);
    }
  } catch (e) {
    for (const [t] of tmps) await rm(t, { force: true });
    throw e;
  }
  for (const [t, d] of tmps) await rename(t, d);
}

const metaJson = (m: Meta) => JSON.stringify(m, null, 2) + '\n';
const eventLine = (e: GlazeEvent) => `  [${e.race.season} R${e.race.round}] ${e.title} - ${e.detail}`;

export async function run(argv: string[], deps: RunDeps = {}): Promise<number> {
  const root = deps.root ?? REPO_ROOT;
  const now = deps.now ?? new Date();
  const log = deps.log ?? ((s: string) => console.log(s));
  const doSync = deps.sync ?? ((ds, o) => realSync(ds, o));
  const load = deps.load ?? loadDataset;
  const meta = await loadMeta(root);

  if (argv.includes('--heartbeat')) {
    await writeAtomic(root, [['data/meta.json', metaJson({ ...meta, heartbeat: now.toISOString() })]]);
    log('heartbeat written');
    return 0;
  }

  const ds = await load(root);

  if (argv.includes('--recompute')) {
    const snapshot = computeSnapshot(ds, { now });
    const events: EventsFile = { schemaVersion: 1, updatedAt: now.toISOString(), events: replayHistory(ds, now) };
    const prev = await readOpt<Snapshot>(root, SNAP);
    validateAll({ snapshot, events, prev, opts: { recompute: true } });
    const nm: Meta = { ...meta, lastProcessed: { season: snapshot.asOf.season, round: snapshot.asOf.round }, lastChecked: now.toISOString() };
    await writeAtomic(root, [[SNAP, stringify(snapshot)], [EVENTS, stringify(events)], ['data/meta.json', metaJson(nm)]]);
    log(`recomputed: ${events.events.length} events, asOf ${snapshot.asOf.season} R${snapshot.asOf.round}`);
    return 0;
  }

  const res = await doSync(ds, { now, log });
  if (!res.changed.length && !res.corrections.length) {
    log('no new race');
    return 0;
  }
  const nds = res.dataset;
  const touched = new Map<string, Ref>();
  for (const r of [...res.changed, ...res.corrections]) touched.set(key(r), { season: r.season, round: r.round });
  const refs = [...touched.values()].sort(cmp);
  const corrected = new Set(res.corrections.map(key));
  const races = [...nds.races].sort(cmp);

  const after = computeSnapshot(nds, { now });
  const snapAt = (r: Ref | undefined): Snapshot | null => (r ? computeSnapshot(nds, { asOf: r, now }) : null);

  // previous snapshot: state as of the last round before the earliest touched round
  const earliest = refs[0] as Ref;
  const prevRace = [...races].reverse().find((r) => cmp(r, earliest) < 0);
  const before = snapAt(prevRace);

  const fresh: GlazeEvent[] = [];
  for (const ref of refs) {
    const i = races.findIndex((r) => key(r) === key(ref));
    if (i < 0) continue;
    const a = snapAt(ref) as Snapshot;
    const b = snapAt(races[i - 1]);
    fresh.push(...detectEvents(b, a, a.asOf));
  }

  const existing = (await readOpt<EventsFile>(root, EVENTS))?.events ?? [];
  const kept = existing.filter((e) => !corrected.has(key(e.race)));
  const events: EventsFile = { schemaVersion: 1, updatedAt: now.toISOString(), events: mergeEvents([...kept, ...fresh]) };
  const stored = await readOpt<Snapshot>(root, SNAP);
  validateAll({ snapshot: after, events, prev: stored ?? before, opts: { corrections: res.corrections } });

  const nm: Meta = { ...meta, lastProcessed: { season: after.asOf.season, round: after.asOf.round }, lastChecked: now.toISOString() };
  await saveDataset(nds, root);
  await writeAtomic(root, [[SNAP, stringify(after)], [EVENTS, stringify(events)], ['data/meta.json', metaJson(nm)]]);
  log(`processed ${refs.map(key).join(', ')} (${res.corrections.length} corrections); ${fresh.length} events`);
  for (const e of fresh) log(eventLine(e));
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then(
    (c) => process.exit(c),
    (e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    },
  );
}
