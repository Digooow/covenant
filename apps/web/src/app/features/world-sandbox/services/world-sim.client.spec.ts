import { DEFAULT_WORLD_MAP_ID } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import { createWorldSimClient } from './world-sim.client';
import type { SimWorkerCommand } from './world-sim.worker';

class FakeSimWorker {
  readonly commands: SimWorkerCommand[] = [];
  terminated = false;

  addEventListener(): void {
    return undefined;
  }

  postMessage(cmd: SimWorkerCommand): void {
    this.commands.push(cmd);
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe('world-sim.client', () => {
  it('initializes sim-1, forwards actor commands, and terminates cleanly on dispose', () => {
    const fake = new FakeSimWorker();
    const client = createWorldSimClient(DEFAULT_WORLD_MAP_ID, () => fake as unknown as Worker, 16);
    expect(client.isActive()).toBe(true);
    expect(client.workerStats().map((s) => s.id)).toEqual(['sim-1']);
    expect(fake.commands[0]?.kind).toBe('init');

    client.setLocalFocus(10, 2, 20, 500);
    client.upsertRemoteSample(
      1,
      {
        accountId: 'acc-1',
        username: 'Kael',
        mapId: DEFAULT_WORLD_MAP_ID,
        seq: 1,
        position: { x: 11, y: 2, z: 20 },
        yawRad: 0,
        locomotion: 'walk',
        serverTimeMs: 500,
      },
      500,
    );
    client.removeRemote(1);
    expect(fake.commands.map((c) => c.kind)).toEqual(['init', 'upsertActor', 'removeActor']);

    client.dispose();
    expect(client.isActive()).toBe(false);
    expect(client.workerStats()).toEqual([]);
    expect(fake.terminated).toBe(true);
    expect(fake.commands.at(-1)?.kind).toBe('stop');
  });
});
