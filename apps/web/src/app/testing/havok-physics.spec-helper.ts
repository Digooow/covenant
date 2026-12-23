import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { HavokPlugin } from '@babylonjs/core/Physics/v2/Plugins/havokPlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsShapeBox } from '@babylonjs/core/Physics/v2/physicsShape';
import '@babylonjs/core/Physics/joinedPhysicsEngineComponent';
import '@babylonjs/core/Physics/v2/physicsEngineComponent';
import { Scene } from '@babylonjs/core/scene';
import HavokPhysics from '@babylonjs/havok';

type HavokModule = Awaited<ReturnType<typeof HavokPhysics>>;

interface NodeProcessLike {
  readonly getBuiltinModule: (name: 'fs') => { readFileSync: (path: string) => Uint8Array };
  readonly cwd: () => string;
}

/** O WASM do Havok de verdade, lido do disco (os specs rodam no Node do Vitest). */
const HAVOK_WASM_FROM_WEB_APP = '../../node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm';
const FLOOR_SIZE_M = 400;

let havok: Promise<HavokModule> | null = null;

export function loadTestHavok(): Promise<HavokModule> {
  const nodeProcess = (globalThis as unknown as { readonly process: NodeProcessLike }).process;
  havok ??= (() => {
    const bytes = nodeProcess
      .getBuiltinModule('fs')
      .readFileSync(`${nodeProcess.cwd()}/${HAVOK_WASM_FROM_WEB_APP}`);
    const wasmBinary = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    return HavokPhysics({ wasmBinary });
  })();
  return havok;
}

/** Cena sem tela com Havok e um chão plano em y = 0. */
export async function createHavokTestScene(): Promise<{ scene: Scene; dispose: () => void }> {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.enablePhysics(new Vector3(0, -9.81, 0), new HavokPlugin(true, await loadTestHavok()));
  const floor = new PhysicsBody(
    new TransformNode('chao-teste', scene),
    PhysicsMotionType.STATIC,
    false,
    scene,
  );
  floor.shape = new PhysicsShapeBox(
    new Vector3(0, -0.5, 0),
    Quaternion.Identity(),
    new Vector3(FLOOR_SIZE_M, 1, FLOOR_SIZE_M),
    scene,
  );
  return {
    scene,
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}
