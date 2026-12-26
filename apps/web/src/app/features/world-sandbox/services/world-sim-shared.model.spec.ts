import { describe, expect, it } from 'vitest';
import {
  createSharedSimChannel,
  decodeLocomotion,
  encodeLocomotion,
  publishSimActors,
  readSimActors,
  readSimGeneration,
  readSimLocalFocus,
  writeSimLocalFocus,
} from './world-sim-shared.model';

describe('world-sim-shared.model', () => {
  it('writes and reads local focus and double-buffered actors lock-free', () => {
    const channel = createSharedSimChannel(8, true);
    writeSimLocalFocus(channel, 12, 34, 56, 789);
    const focus = { x: 0, y: 0, z: 0, nowMs: 0 };
    expect(readSimLocalFocus(channel, focus)).toBe(1);
    expect(focus).toEqual({ x: 12, y: 34, z: 56, nowMs: 789 });

    const gen = publishSimActors(
      channel,
      2,
      (writer) => {
        writer.write(0, { slotId: 7, x: 1, y: 2, z: 3, yawRad: 0.5, locomotion: 'run', flags: 3 });
        writer.write(1, { slotId: 9, x: 4, y: 5, z: 6, yawRad: -1, locomotion: 'jump', flags: 0 });
      },
      1000,
    );
    expect(gen).toBe(1);
    expect(readSimGeneration(channel)).toBe(1);

    const seen: unknown[] = [];
    const count = readSimActors(channel, (actor) => {
      seen.push({ ...actor });
    });
    expect(count).toBe(2);
    expect(seen).toEqual([
      { slotId: 7, x: 1, y: 2, z: 3, yawRad: 0.5, locomotion: 'run', flags: 3 },
      { slotId: 9, x: 4, y: 5, z: 6, yawRad: -1, locomotion: 'jump', flags: 0 },
    ]);
    expect(decodeLocomotion(encodeLocomotion('fall'))).toBe('fall');
  });
});
