import { Injectable, computed, inject, signal } from '@angular/core';
import {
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
  createInitialTrainingState,
} from '@covenant/shared';
import type { Subscription } from 'rxjs';
import { extractApiErrorMessage } from '../../../core/http/api-error.util';
import { createAccountEpoch, resetOnAccountChange } from '../../../core/stores/account-scope.util';
import { ActiveCharacterStore } from '../../../core/stores/active-character.store';
import { AuthStore } from '../../../core/stores/auth.store';
import { CharacterApiClient } from '../../../core/http/character-api.client';
import { CharacterDraftState } from './character-draft.state';
import {
  CLOUD_SAVE_PROMPT,
  type CharacterMutationState,
  type CharacterStudioTab,
  buildVisitorPreviewSheet,
  computeTrainingEffectiveVitals,
  resolveSheetTrainingState,
} from './character-studio.constants';

export type { CharacterMutationState, CharacterStudioTab } from './character-studio.constants';

@Injectable({ providedIn: 'root' })
export class CharacterStudioStore {
  private readonly api = inject(CharacterApiClient);
  private readonly auth = inject(AuthStore);
  private readonly roster = inject(ActiveCharacterStore);
  private readonly epoch = createAccountEpoch();
  private mutationSub: Subscription | null = null;

  private readonly activeTabSignal = signal<CharacterStudioTab>('create');
  private readonly mutationSignal = signal<CharacterMutationState>({ status: 'idle' });
  private readonly visitorPreviewSignal = signal<CharacterSheet | null>(null);
  private readonly trainingMapSignal = signal<Readonly<Record<string, CharacterTrainingState>>>({});
  private readonly lastTrainingSignal = signal<SkillTrainingResult | null>(null);
  private readonly draft = new CharacterDraftState();

  readonly charactersState = this.roster.rosterState;
  readonly selectedCharacterId = this.roster.selectedId;
  readonly activeTab = this.activeTabSignal.asReadonly();
  readonly mutationState = this.mutationSignal.asReadonly();
  readonly draftName = this.draft.name;
  readonly draftOriginKey = this.draft.originKey;
  readonly draftAppearance = this.draft.appearance;
  readonly draftAllocation = this.draft.allocation;
  readonly lastTrainingResult = this.lastTrainingSignal.asReadonly();

  readonly isSubmitting = computed(() => this.mutationSignal().status === 'submitting');
  readonly savedCharacters = this.roster.characters;
  readonly loadErrorMessage = this.roster.loadErrorMessage;
  readonly canCreateMore = computed(
    () => this.savedCharacters().length < CHARACTER_MAX_PER_ACCOUNT,
  );
  readonly remainingInitialPoints = this.draft.remainingPoints;
  readonly draftAttributes = this.draft.attributes;
  readonly draftVitals = this.draft.vitals;
  readonly draftOrigin = this.draft.origin;
  readonly draftStarterKitWeightKg = this.draft.starterKitWeightKg;

  readonly activeSheet = computed<CharacterSheet | null>(() => {
    if (!this.auth.isAuthenticated()) return this.visitorPreviewSignal();
    return this.roster.activeCharacter();
  });

  readonly isShowingPreview = computed(
    () => !this.auth.isAuthenticated() && this.visitorPreviewSignal() !== null,
  );

  constructor() {
    resetOnAccountChange(() => {
      this.epoch.bump();
      this.mutationSub?.unsubscribe();
      this.mutationSub = null;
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

  setDraftName = (name: string) => this.editDraft(() => this.draft.setName(name));
  setDraftOrigin = (originKey: CharacterOriginKey) =>
    this.editDraft(() => this.draft.setOrigin(originKey));
  setDraftBodyModel = (bodyModel: CharacterBodyModel) =>
    this.editDraft(() => this.draft.setBodyModel(bodyModel));
  /** Herói pronto (começa com a roupa original) ou `null` para o corpo personalizável do kit. */
  setDraftHeroModel = (heroModel: CharacterHeroModel | null) =>
    this.editDraft(() => this.draft.setHeroModel(heroModel));
  updateAppearance = (patch: Partial<CharacterAppearance>) =>
    this.editDraft(() => this.draft.updateAppearance(patch));
  adjustInitialPoint = (key: CharacterAttributeKey, delta: number) =>
    this.editDraft(() => this.draft.adjustPoint(key, delta));
  resetInitialAllocation = () => this.editDraft(() => this.draft.resetAllocation());

  applyInitialPreset(presetKey: 'balanced' | 'vanguard' | 'arcanist'): void {
    if (this.draft.applyPreset(presetKey)) this.clearFeedback();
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
    const parsed = this.draft.validate(requireName);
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
    const parsed = this.draft.validate(true);
    if (!parsed.valid) {
      this.mutationSignal.set({ status: 'error', message: parsed.message });
      return;
    }
    this.mutationSignal.set({ status: 'submitting' });
    const epoch = this.epoch.current();
    this.mutationSub?.unsubscribe();
    this.mutationSub = this.api.createCharacter(parsed.payload).subscribe({
      next: (created) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.roster.upsert(created);
        this.roster.select(created.id);
        this.activeTabSignal.set('sheet');
        this.draft.setName('');
        this.mutationSignal.set({
          status: 'success',
          message: `${created.name} criado sem classe fixa e pronto para treinar!`,
        });
      },
      error: (err: unknown) => {
        if (this.epoch.isCurrent(epoch))
          this.setMutationError(err, 'Não foi possível criar o personagem.');
      },
    });
  }

  allocatePoints(characterId: string, allocations: CharacterAttributeAllocation): void {
    if (this.isSubmitting()) return;
    this.mutationSignal.set({ status: 'submitting' });
    const epoch = this.epoch.current();
    this.mutationSub?.unsubscribe();
    this.mutationSub = this.api.allocateAttributes(characterId, { allocations }).subscribe({
      next: (updated) => {
        if (!this.epoch.isCurrent(epoch)) return;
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
      error: (err: unknown) => {
        if (this.epoch.isCurrent(epoch))
          this.setMutationError(err, 'Não foi possível alocar os pontos.');
      },
    });
  }

  clearFeedback(): void {
    const status = this.mutationSignal().status;
    if (status === 'error' || status === 'success') this.mutationSignal.set({ status: 'idle' });
  }

  private editDraft(change: () => void): void {
    change();
    this.clearFeedback();
  }

  private setMutationError(err: unknown, fallback: string): void {
    this.mutationSignal.set({ status: 'error', message: extractApiErrorMessage(err, fallback) });
  }
}
