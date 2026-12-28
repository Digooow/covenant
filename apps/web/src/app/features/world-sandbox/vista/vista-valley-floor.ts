import { type WorldMapLayout, type WorldPlanarPoint, sampleMacroHeight } from '@covenant/shared';
import type { AtmosphereFogUniforms } from '../services/world-atmosphere-fog.model';
import { VISTA_ENABLED } from './vista-mode';

/**
 * Altura do vale em volta da câmera. O ar azul da vista é contado a partir dela, e não do nível do
 * mar: num planalto a 400 m a conta absoluta dava ar rarefeito e a paisagem perdia a profundidade.
 */
export const VALLEY_FLOOR = {
  PROBE_M: 1_600,
  PROBES: 8,
  /** Parte da diferença que cada leitura (duas por segundo) corrige; salto maior que isto encaixa. */
  EASE: 0.12,
  SNAP_M: 250,
} as const;

export type HeightReader = (point: WorldPlanarPoint) => number;

export function valleyFloorAt(heightAt: HeightReader, x: number, z: number): number {
  let sum = 0;
  for (let probe = 0; probe < VALLEY_FLOOR.PROBES; probe += 1) {
    const angle = (probe / VALLEY_FLOOR.PROBES) * Math.PI * 2;
    const at = {
      x: x + Math.cos(angle) * VALLEY_FLOOR.PROBE_M,
      z: z + Math.sin(angle) * VALLEY_FLOOR.PROBE_M,
    };
    sum += Math.max(0, heightAt(at));
  }
  return Math.min(sum / VALLEY_FLOOR.PROBES, Math.max(0, heightAt({ x, z })));
}

export type VistaAir = (
  eye: { readonly x: number; readonly z: number },
  uniforms: AtmosphereFogUniforms,
) => AtmosphereFogUniforms;

/** Põe a altura do vale no quarto número de `atmoInAway`, que o visual padrão não usa. */
export function createVistaAir(layout: WorldMapLayout, enabled: boolean = VISTA_ENABLED): VistaAir {
  if (!enabled) return (_eye, uniforms) => uniforms;
  let floor: number | null = null;
  return (eye, uniforms) => {
    const target = valleyFloorAt((point) => sampleMacroHeight(layout, point), eye.x, eye.z);
    const far = floor === null || Math.abs(target - floor) > VALLEY_FLOOR.SNAP_M;
    floor = far || floor === null ? target : floor + (target - floor) * VALLEY_FLOOR.EASE;
    const [r, g, b] = uniforms.inAway;
    return { ...uniforms, inAway: [r, g, b, floor] };
  };
}
