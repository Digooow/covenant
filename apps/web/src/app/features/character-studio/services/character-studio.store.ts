import { Injectable, computed, inject, signal } from '@angular/core';
import {
  CHARACTER_INITIAL_ATTRIBUTE_POOL,
  CHARACTER_MAX_PER_ACCOUNT,
  type CharacterAppearance,
  type CharacterAttributeAllocation,
  type CharacterAttributeKey,
  type CharacterBodyModel,
  type CharacterHeroModel,
  type CharacterOriginKey,
  type CharacterSheet,
  type CharacterTrainingState,
  DEFAULT_EMERGENT_ARCHETYPE,
  type SkillTrainingResult,
  applySkillTrainingAction,
  buildInitialAttributes,
  computeCharacterDerivedVitals,
  computeStarterKitWeightKg,
  createInitialTrainingState,
  getCharacterOriginByKey,
  outfitForModelChange,
  sumAttributeAllocation,
} from '@covenant/shared';
import { extractApiErrorMessage } from '../../../core/http/api-error.util';
import { resetOnAccountChange } from '../../../core/stores/account-scope.util';
import { ActiveCharacterStore } from '../../../core/stores/active-character.store';
import { AuthStore } from '../../../core/stores/auth.store';
import { CharacterApiClient } from '../../../core/http/character-api.client';
import {
  CLOUD_SAVE_PROMPT,
  type CharacterMutationState,
  type CharacterStudioTab,
  DEFAULT_CHARACTER_APPEARANCE,
  DEFAULT_PRESET_ALLOCATION,
  adjustAllocationPoint,
  buildVisitorPreviewSheet,
  computeTrainingEffectiveVitals,
  createZeroAllocation,
  resolveInitialPresetAllocation,
  resolveSheetTrainingState,
  validateCharacterDraftPayload,
} from './character-studio.constants';

export type { CharacterMutationState, CharacterStudioTab } from './character-studio.constants';

@Injectable({ providedIn: 'root' })
export class CharacterStudioStore {
  private readonly api = inject(CharacterApiClient);
  private readonly auth = inject(AuthStore);
  private readonly roster = inject(ActiveCharacterStore);

  private readonly activeTabSignal = signal<CharacterStudioTab>('create');
  private readonly mutationSignal = signal<CharacterMutationState>({ status: 'idle' });
  private readonly visitorPreviewSignal = signal<CharacterSheet | null>(null);
  private readonly trainingMapSignal = signal<Readonly<Record<string, CharacterTrainingState>>>({});
  private readonly lastTrainingSignal = signal<SkillTrainingResult | null>(null);

  private readonly draftNameSignal = signal('');
  private readonly draftOriginSignal = signal<CharacterOriginKey>('settler');
  private readonly draftAppearanceSignal = signal<CharacterAppearance>(
    DEFAULT_CHARACTER_APPEARANCE,
  );
  private readonly draftAllocationSignal = signal<CharacterAttributeAllocation>({
    ...DEFAULT_PRESET_ALLOCATION,
  });

  readonly charactersState = this.roster.rosterState;
  readonly selectedCharacterId = this.roster.selectedId;
  readonly activeTab = this.activeTabSignal.asReadonly();
  readonly mutationState = this.mutationSignal.asReadonly();
  readonly draftName = this.draftNameSignal.asReadonly();
  readonly draftOriginKey = this.draftOriginSignal.asReadonly();
  readonly draftAppearance = this.draftAppearanceSignal.asReadonly();
  readonly draftAllocation = this.draftAllocationSignal.asReadonly();
  readonly lastTrainingResult = this.lastTrainingSignal.asReadonly();

  readonly isSubmitting = computed(() => this.mutationSignal().status === 'submitting');
  readonly savedCharacters = this.roster.characters;
  readonly loadErrorMessage = this.roster.loadErrorMessage;
  readonly canCreateMore = computed(
    () => this.savedCharacters().length < CHARACTER_MAX_PER_ACCOUNT,
  );
  readonly remainingInitialPoints = computed(
    () => CHARACTER_INITIAL_ATTRIBUTE_POOL - sumAttributeAllocation(this.draftAllocationSignal()),
  );
  readonly draftAttributes = computed(() => buildInitialAttributes(this.draftAllocationSignal()));
  readonly draftVitals = computed(() => computeCharacterDerivedVitals(1, this.draftAttributes()));
  readonly draftOrigin = computed(() => getCharacterOriginByKey(this.draftOriginSignal()));
  readonly draftStarterKitWeightKg = computed(() =>
    computeStarterKitWeightKg(this.draftOriginSignal()),
  );

  readonly activeSheet = computed<CharacterSheet | null>(() => {
    if (!this.auth.isAuthenticated()) return this.visitorPreviewSignal();
    return this.roster.activeCharacter();
  });

  readonly isShowingPreview = computed(
    () => !this.auth.isAuthenticated() && this.visitorPreviewSignal() !== null,
  );

  constructor() {
    resetOnAccountChange(() => {
      this.mutationSignal.set({ status: 'idle' });
      this.trainingMapSignal.set({});
      this.lastTrainingSignal.set(null);
    });
  }

  readonly activeTrainingState = computed<CharacterTrainingState | null>(() =>
    resolveSheetTrainingState(this.activeSheet(), this.trainingMapSignal()),
  );

  readonly activeEffectiveAttributes = computed(
    () =>
      this.activeTrainingState()?.attributes ??
      this.activeSheet()?.attributes ??
      this.draftAttributes(),
  );

  readonly activeEffectiveVitals = computed(() =>
    computeTrainingEffectiveVitals(this.activeSheet(), this.activeTrainingState()),
  );

  readonly activeEmergentArchetype = computed(
    () => this.activeTrainingState()?.emergentArchetype ?? DEFAULT_EMERGENT_ARCHETYPE,
  );

  /** Recarrega os personagens; `preferCreate` mantém a aba de criação aberta (ex.: "+ Criar Personagem"). */
  loadCharacters(preferCreate = false): void {
    if (preferCreate) {
      this.activeTabSignal.set('create');
    }
    this.roster.load((items) => {
      this.activeTabSignal.set(items.length > 0 && !preferCreate ? 'sheet' : 'create');
    });
  }

  setDraftName(name: string): void {
    this.draftNameSignal.set(name);
    this.clearFeedback();
  }

  setDraftOrigin(originKey: CharacterOriginKey): void {
    this.draftOriginSignal.set(originKey);
    this.clearFeedback();
  }

  setDraftBodyModel(bodyModel: CharacterBodyModel): void {
    this.draftAppearanceSignal.update((current) => ({
      ...current,
      bodyModel,
      heroModel: null,
      outfitStyle: outfitForModelChange(current.outfitStyle, null),
    }));
    this.clearFeedback();
  }

  /** Herói pronto (começa com a roupa original) ou `null` para o corpo personalizável do kit. */
  setDraftHeroModel(heroModel: CharacterHeroModel | null): void {
    this.draftAppearanceSignal.update((current) => ({
      ...current,
      heroModel,
      outfitStyle: outfitForModelChange(current.outfitStyle, heroModel),
    }));
    this.clearFeedback();
  }

  updateAppearance(patch: Partial<CharacterAppearance>): void {
    this.draftAppearanceSignal.update((current) => ({ ...current, ...patch }));
    this.clearFeedback();
  }

  adjustInitialPoint(key: CharacterAttributeKey, delta: number): void {
    const remainingPool = this.remainingInitialPoints();
    this.draftAllocationSignal.update((current) =>
      adjustAllocationPoint({ current, key, delta, remainingPool }),
    );
    this.clearFeedback();
  }

  applyInitialPreset(presetKey: 'balanced' | 'vanguard' | 'arcanist'): void {
    const allocation = resolveInitialPresetAllocation(presetKey);
    if (!allocation) return;
    this.draftAllocationSignal.set(allocation);
    this.clearFeedback();
  }

  resetInitialAllocation(): void {
    this.draftAllocationSignal.set(createZeroAllocation());
    this.clearFeedback();
  }

  openCreateTab(): void {
    this.activeTabSignal.set('create');
    this.clearFeedback();
  }

  openSheetTab(): void {
    const current = this.activeSheet();
    if (current) {
      if (this.auth.isAuthenticated()) this.roster.select(current.id);
      this.activeTabSignal.set('sheet');
      this.clearFeedback();
      return;
    }
    this.openVisitorPreview();
  }

  openBazaarTab(): void {
    this.activeTabSignal.set('bazaar');
    this.clearFeedback();
  }

  selectCharacter(characterId: string): void {
    this.roster.select(characterId);
    this.activeTabSignal.set('sheet');
    this.lastTrainingSignal.set(null);
    this.clearFeedback();
  }

  trainSkill(skillId: string): void {
    const sheet = this.activeSheet();
    const current = this.activeTrainingState();
    if (!sheet || !current) return;
    const result = applySkillTrainingAction(current, skillId, 32);
    this.trainingMapSignal.update((map) => ({ ...map, [sheet.id]: result.nextState }));
    this.lastTrainingSignal.set(result);
  }

  openVisitorPreview(requireName = false): void {
    const parsed = this.validateDraft(requireName);
    if (!parsed.valid) {
      this.mutationSignal.set({ status: 'error', message: parsed.message });
      return;
    }
    const { initialAttributes: allocation, ...rest } = parsed.payload;
    this.visitorPreviewSignal.set(buildVisitorPreviewSheet({ ...rest, allocation }));
    this.activeTabSignal.set('sheet');
    this.clearFeedback();
  }

  requestCloudSaveLogin(): void {
    this.auth.requestAccountAccess(
      CLOUD_SAVE_PROMPT.title,
      CLOUD_SAVE_PROMPT.description,
      CLOUD_SAVE_PROMPT.route,
    );
  }

  submitCreate(): void {
    if (this.isSubmitting()) return;
    if (!this.auth.isAuthenticated()) {
      if (this.auth.devFeaturesUnlocked()) {
        this.openVisitorPreview(true);
        return;
      }
      this.requestCloudSaveLogin();
      return;
    }
    const parsed = this.validateDraft(true);
    if (!parsed.valid) {
      this.mutationSignal.set({ status: 'error', message: parsed.message });
      return;
    }
    this.mutationSignal.set({ status: 'submitting' });
    this.api.createCharacter(parsed.payload).subscribe({
      next: (created) => {
        this.roster.upsert(created);
        this.roster.select(created.id);
        this.activeTabSignal.set('sheet');
        this.draftNameSignal.set('');
        this.mutationSignal.set({
          status: 'success',
          message: `${created.name} criado sem classe fixa e pronto para treinar!`,
        });
      },
      error: (err: unknown) => this.setMutationError(err, 'Não foi possível criar o personagem.'),
    });
  }

  allocatePoints(characterId: string, allocations: CharacterAttributeAllocation): void {
    if (this.isSubmitting()) return;
    this.mutationSignal.set({ status: 'submitting' });
    this.api.allocateAttributes(characterId, { allocations }).subscribe({
      next: (updated) => {
        this.roster.upsert(updated);
        this.roster.select(updated.id);
        this.trainingMapSignal.update((map) => ({
          ...map,
          [updated.id]: createInitialTrainingState(
            updated.attributes,
            updated.totalSkillMilestones,
          ),
        }));
        this.mutationSignal.set({ status: 'success', message: 'Pontos alocados com sucesso.' });
      },
      error: (err: unknown) => this.setMutationError(err, 'Não foi possível alocar os pontos.'),
    });
  }

  clearFeedback(): void {
    const status = this.mutationSignal().status;
    if (status === 'error' || status === 'success') this.mutationSignal.set({ status: 'idle' });
  }

  private validateDraft(requireName: boolean) {
    return validateCharacterDraftPayload({
      rawName: this.draftNameSignal(),
      originKey: this.draftOriginSignal(),
      appearance: this.draftAppearanceSignal(),
      initialAttributes: this.draftAllocationSignal(),
      requireName,
    });
  }

  private setMutationError(err: unknown, fallback: string): void {
    this.mutationSignal.set({ status: 'error', message: extractApiErrorMessage(err, fallback) });
  }
}
