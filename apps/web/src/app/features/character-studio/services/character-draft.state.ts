import { computed, signal } from '@angular/core';
import {
  CHARACTER_INITIAL_ATTRIBUTE_POOL,
  type CharacterAppearance,
  type CharacterAttributeAllocation,
  type CharacterAttributeKey,
  type CharacterBodyModel,
  type CharacterHeroModel,
  type CharacterOriginKey,
  buildInitialAttributes,
  computeCharacterDerivedVitals,
  computeStarterKitWeightKg,
  getCharacterOriginByKey,
  outfitForModelChange,
  sumAttributeAllocation,
} from '@covenant/shared';
import {
  DEFAULT_CHARACTER_APPEARANCE,
  DEFAULT_PRESET_ALLOCATION,
  adjustAllocationPoint,
  createZeroAllocation,
  resolveInitialPresetAllocation,
  validateCharacterDraftPayload,
} from './character-studio.constants';

/** Rascunho do criador de personagem: nome, origem, aparência e pontos iniciais. */
export class CharacterDraftState {
  private readonly nameSignal = signal('');
  private readonly originSignal = signal<CharacterOriginKey>('settler');
  private readonly appearanceSignal = signal<CharacterAppearance>(DEFAULT_CHARACTER_APPEARANCE);
  private readonly allocationSignal = signal<CharacterAttributeAllocation>({
    ...DEFAULT_PRESET_ALLOCATION,
  });

  readonly name = this.nameSignal.asReadonly();
  readonly originKey = this.originSignal.asReadonly();
  readonly appearance = this.appearanceSignal.asReadonly();
  readonly allocation = this.allocationSignal.asReadonly();
  readonly remainingPoints = computed(
    () => CHARACTER_INITIAL_ATTRIBUTE_POOL - sumAttributeAllocation(this.allocationSignal()),
  );
  readonly attributes = computed(() => buildInitialAttributes(this.allocationSignal()));
  readonly vitals = computed(() => computeCharacterDerivedVitals(1, this.attributes()));
  readonly origin = computed(() => getCharacterOriginByKey(this.originSignal()));
  readonly starterKitWeightKg = computed(() => computeStarterKitWeightKg(this.originSignal()));

  setName = (name: string) => this.nameSignal.set(name);
  setOrigin = (originKey: CharacterOriginKey) => this.originSignal.set(originKey);

  setBodyModel(bodyModel: CharacterBodyModel): void {
    this.appearanceSignal.update((current) => ({
      ...current,
      bodyModel,
      heroModel: null,
      outfitStyle: outfitForModelChange(current.outfitStyle, null),
    }));
  }

  /** Herói pronto (começa com a roupa original) ou `null` para o corpo personalizável do kit. */
  setHeroModel(heroModel: CharacterHeroModel | null): void {
    this.appearanceSignal.update((current) => ({
      ...current,
      heroModel,
      outfitStyle: outfitForModelChange(current.outfitStyle, heroModel),
    }));
  }

  updateAppearance = (patch: Partial<CharacterAppearance>) =>
    this.appearanceSignal.update((current) => ({ ...current, ...patch }));

  adjustPoint(key: CharacterAttributeKey, delta: number): void {
    const remainingPool = this.remainingPoints();
    this.allocationSignal.update((current) =>
      adjustAllocationPoint({ current, key, delta, remainingPool }),
    );
  }

  /** Aplica um preset; devolve `false` se a chave não existir. */
  applyPreset(presetKey: 'balanced' | 'vanguard' | 'arcanist'): boolean {
    const allocation = resolveInitialPresetAllocation(presetKey);
    if (!allocation) return false;
    this.allocationSignal.set(allocation);
    return true;
  }

  resetAllocation = () => this.allocationSignal.set(createZeroAllocation());

  validate(requireName: boolean) {
    return validateCharacterDraftPayload({
      rawName: this.nameSignal(),
      originKey: this.originSignal(),
      appearance: this.appearanceSignal(),
      initialAttributes: this.allocationSignal(),
      requireName,
    });
  }
}
