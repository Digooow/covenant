import type { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { scheduleMaterialRefreeze } from './world-nature-reveal.plugin';

const GLOW_KEY = 'natureGlowBase';
const GLOW_EPSILON = 1e-4;

/**
 * Plantas do kit com brilho próprio (emissive) para a textura do Tripo não ficar escura de dia.
 * Guarda o brilho de dia; `dimNatureGlow` o multiplica pela luz do céu, senão a planta brilha
 * verde-limão à noite no meio da grama escura.
 */
export function markNatureGlow(material: PBRMaterial, dayGlow: Color3): void {
  material.metadata = { ...(material.metadata as object | null), [GLOW_KEY]: dayGlow.clone() };
  material.emissiveColor = dayGlow.clone();
}

const FULL_GLOW = new Color3(1, 1, 1);
const SHARE_SCRATCH = new Color3(1, 1, 1);

/** Quanto da luz do dia a planta recebe agora, por cor (o `skyTint` que `dimNatureGlow` aplicou). */
export function natureGlowShare(material: PBRMaterial): Color3 {
  const base: unknown = (material.metadata as Record<string, unknown> | null)?.[GLOW_KEY];
  if (!(base instanceof Color3)) return FULL_GLOW;
  const { r, g, b } = material.emissiveColor;
  return SHARE_SCRATCH.set(
    r / Math.max(base.r, GLOW_EPSILON),
    g / Math.max(base.g, GLOW_EPSILON),
    b / Math.max(base.b, GLOW_EPSILON),
  );
}

export function dimNatureGlow(material: Material, skyTint: Color3): void {
  if (!(material instanceof PBRMaterial)) return;
  const base: unknown = (material.metadata as Record<string, unknown> | null)?.[GLOW_KEY];
  if (!(base instanceof Color3)) return;
  const nr = base.r * skyTint.r;
  const ng = base.g * skyTint.g;
  const nb = base.b * skyTint.b;
  const cur = material.emissiveColor;
  if (
    Math.abs(nr - cur.r) < GLOW_EPSILON &&
    Math.abs(ng - cur.g) < GLOW_EPSILON &&
    Math.abs(nb - cur.b) < GLOW_EPSILON
  ) {
    return;
  }
  const wasFrozen = material.isFrozen;
  if (wasFrozen) material.unfreeze();
  cur.set(nr, ng, nb);
  if (wasFrozen) scheduleMaterialRefreeze(material);
}
