import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import type {
  FreeFlightState,
  LocalAvatarFrame,
} from '../../../core/engine-ports/world-sandbox.port';
import { FREE_FLIGHT } from '../free-flight/world-free-flight.model';
import { IDLE_CHIBI_INPUT } from './chibi-locomotion.model';
import { type WorldFrameParts, bindWorldFrameStep } from './world-frame-step';

const frame: LocalAvatarFrame = {
  position: { x: 1, y: 2, z: 3 },
  velocity: { x: 0, y: 0, z: 0 },
  yawRad: 0,
  locomotion: 'idle',
};

function createParts(flight: FreeFlightState | null) {
  let step: () => void = () => undefined;
  const character = {
    fly: vi.fn(() => frame),
    update: vi.fn(() => frame),
    consumeDashStarted: vi.fn(() => false),
  };
  const sync = {
    publishLocalFrame: vi.fn(),
    sampleRemoteAvatars: vi.fn(() => []),
    consumeCorrection: vi.fn(() => null),
    consumeTeleport: vi.fn(() => null),
  };
  const avatar = {
    root: { position: { set: vi.fn() }, rotation: { x: 0, y: 0 } },
    play: vi.fn(),
  };
  const parts = {
    engine: { getDeltaTime: () => 16 },
    scene: { onAfterPhysicsObservable: { add: (cb: () => void) => (step = cb) } },
    sync,
    layout: getWorldMapLayout(DEFAULT_WORLD_MAP_ID),
    character,
    followCamera: {
      heading: () => 0,
      follow: vi.fn(),
      snapTo: vi.fn(),
      camera: { globalPosition: { y: 12 } },
    },
    local: { current: () => avatar },
    ground: { follow: vi.fn(), dispose: vi.fn() },
    shadows: { follow: vi.fn() },
    remotes: { render: vi.fn() },
    stamina: { gate: (input: unknown) => input, settle: vi.fn() },
    freeFlight: flight ? { read: () => flight } : undefined,
  } as unknown as WorldFrameParts;
  const input = { read: () => ({ ...IDLE_CHIBI_INPUT, forward: 1 }), reset: vi.fn() };
  bindWorldFrameStep(parts, input, () => true);
  return { step: () => step(), character, sync };
}

describe('world-frame-step com voo livre (MEL-34)', () => {
  it('anda e publica a posição quando não está voando', () => {
    const { step, character, sync } = createParts(null);
    step();
    expect(character.update).toHaveBeenCalled();
    expect(character.fly).not.toHaveBeenCalled();
    expect(sync.publishLocalFrame).toHaveBeenCalled();
  });

  it('voa sem publicar movimento, para o servidor não ver o salto', () => {
    const { step, character, sync } = createParts({
      active: true,
      noclip: true,
      speedMultiplier: 4,
      vertical: 1,
    });
    step();
    expect(character.update).not.toHaveBeenCalled();
    expect(character.fly).toHaveBeenCalledTimes(1);
    const [, velocity, noclip] = character.fly.mock.calls[0] as unknown as [
      number,
      { x: number; y: number; z: number },
      boolean,
    ];
    expect(noclip).toBe(true);
    expect(Math.hypot(velocity.x, velocity.y, velocity.z)).toBeCloseTo(
      FREE_FLIGHT.BASE_SPEED_MPS * 4,
    );
    expect(sync.publishLocalFrame).not.toHaveBeenCalled();
    expect(sync.sampleRemoteAvatars).toHaveBeenCalled();
  });
});
