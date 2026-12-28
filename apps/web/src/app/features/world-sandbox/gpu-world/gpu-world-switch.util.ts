import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { type TabSwitchSpec, readTabSwitch } from '../../../core/engine-ports/tab-switch.util';

/** Mundo desenhado pela placa (doc 41): `?desenho=placa` liga, `?desenho=normal` desliga. */
const GPU_WORLD_SWITCH: TabSwitchSpec = {
  param: 'desenho',
  value: 'placa',
  storageKey: 'covenant.desenho-placa',
};

/** Sem ela a placa não aceita começar a lista de cada malha no meio do buffer. */
const FIRST_INSTANCE_FEATURE = 'indirect-first-instance';

/** Motor WebGPU que aceita os números de desenho escritos pela placa, ou `null` (segue o de sempre). */
export function gpuWorldEngine(
  engine: AbstractEngine,
  enabled: boolean = readTabSwitch(GPU_WORLD_SWITCH),
): WebGPUEngine | null {
  if (!enabled) return null;
  const gpu = engine.isWebGPU ? (engine as WebGPUEngine) : null;
  if (gpu?.enabledExtensions.includes(FIRST_INSTANCE_FEATURE)) return gpu;
  console.warn('[GpuWorld] Esta placa ou navegador não aceita ?desenho=placa; segue o normal.');
  return null;
}
