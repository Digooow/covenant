import {
  type CharacterAttributeAllocation,
  type CharacterAttributes,
  computeCharacterDerivedVitals,
} from '@covenant/shared';

/** Vitais atuais depois de alocar pontos: sobem pelo ganho de máximo, sem passar do novo teto. */
export function computeAdjustedVitalsAfterAllocation(params: {
  readonly level: number;
  readonly hpCurrent: number;
  readonly staminaCurrent: number;
  readonly manaCurrent: number;
  readonly updatedAttrs: CharacterAttributes;
  readonly allocations: CharacterAttributeAllocation;
}) {
  const previousAttrs: CharacterAttributes = {
    physique: params.updatedAttrs.physique - params.allocations.physique,
    dexterity: params.updatedAttrs.dexterity - params.allocations.dexterity,
    stamina: params.updatedAttrs.stamina - params.allocations.stamina,
    magic: params.updatedAttrs.magic - params.allocations.magic,
    perception: params.updatedAttrs.perception - params.allocations.perception,
    willpower: params.updatedAttrs.willpower - params.allocations.willpower,
    handling: params.updatedAttrs.handling - params.allocations.handling,
  };
  const prevVitals = computeCharacterDerivedVitals(params.level, previousAttrs);
  const nextVitals = computeCharacterDerivedVitals(
    params.level,
    params.updatedAttrs,
  );

  return {
    hpCurrent: Math.min(
      params.hpCurrent + Math.max(0, nextVitals.hpMax - prevVitals.hpMax),
      nextVitals.hpMax,
    ),
    staminaCurrent: Math.min(
      params.staminaCurrent +
        Math.max(0, nextVitals.staminaMax - prevVitals.staminaMax),
      nextVitals.staminaMax,
    ),
    manaCurrent: Math.min(
      params.manaCurrent + Math.max(0, nextVitals.manaMax - prevVitals.manaMax),
      nextVitals.manaMax,
    ),
  };
}
