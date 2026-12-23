import type { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';

const GLOW_KEY = 'natureGlowBase';

/**
 * Plantas do kit com brilho próprio (emissive) para a textura do Tripo não ficar escura de dia.
 * Guarda o brilho de dia; `dimNatureGlow` o multiplica pela luz do céu, senão a planta brilha
 * verde-limão à noite no meio da grama escura.
 */
export function markNatureGlow(material: PBRMaterial, dayGlow: Color3): void {
  material.metadata = { ...(material.metadata as object | null), [GLOW_KEY]: dayGlow.clone() };
  material.emissiveColor = dayGlow.clone();
}

export function dimNatureGlow(material: Material, skyTint: Color3): void {
  if (!(material instanceof PBRMaterial)) return;
  const base: unknown = (material.metadata as Record<string, unknown> | null)?.[GLOW_KEY];
  if (base instanceof Color3) base.multiplyToRef(skyTint, material.emissiveColor);
}
