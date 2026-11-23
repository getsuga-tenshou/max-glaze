import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Dataset } from '../../pipeline/dataset';
import { run } from '../../pipeline/run';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'run-test-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const files = async (d: string): Promise<string[]> => (await readdir(d, { recursive: true })).map(String).sort();

describe('pipeline run', () => {
  it('writes nothing when sync reports no changes', async () => {
    const logs: string[] = [];
    const code = await run([], {
      root: dir,
      now: new Date('2026-01-01T00:00:00Z'),
      load: async () => ({}) as Dataset,
      sync: async (d) => ({ dataset: d, changed: [], corrections: [] }),
      log: (s) => logs.push(s),
    });
    expect(code).toBe(0);
    expect(await files(dir)).toEqual([]);
    expect(logs.join('\n')).toContain('no new race');
  });

  it('--heartbeat writes only meta.json', async () => {
    const now = new Date('2026-02-03T04:05:06Z');
    const code = await run(['--heartbeat'], { root: dir, now, log: () => {} });
    expect(code).toBe(0);
    expect(await files(dir)).toEqual(['data', path.join('data', 'meta.json')]);
    const meta = JSON.parse(await readFile(path.join(dir, 'data', 'meta.json'), 'utf8'));
    expect(meta.heartbeat).toBe(now.toISOString());
  });
});
