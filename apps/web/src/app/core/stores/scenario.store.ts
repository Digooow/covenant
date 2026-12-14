import { isPlatformBrowser } from '@angular/common';
import { Injectable, OnDestroy, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { type ScenarioId, ScenarioIdSchema } from '@covenant/shared';
import { filter } from 'rxjs';
import { PrivacyConsentStore } from './privacy-consent.store';
import { QualityStore } from './quality.store';

export { ScenarioIdSchema, type ScenarioId } from '@covenant/shared';

export type ConcreteScenarioId = Exclude<ScenarioId, 'contextual'>;

export interface ScenarioDefinition {
  readonly id: ScenarioId;
  readonly label: string;
  /** Variante completa (até 1920 px de largura) para telas largas e densas. */
  readonly desktopSrc: string;
  /** Variante compacta (1280 px) para tablets, telas médias e perfil LITE. */
  readonly compactSrc: string;
  /** Recorte retrato leve para celulares em pé. */
  readonly portraitSrc: string;
  readonly isContextual?: boolean;
}

const DEFAULT_SCENARIO_ID: ScenarioId = 'contextual';

type ConcreteScenarioTuple = readonly [id: ConcreteScenarioId, label: string, slug: string];

const CONCRETE_SCENARIO_TUPLES: readonly ConcreteScenarioTuple[] = [
  ['portal', 'Terraço do Portal', 'covenant-portal'],
  ['titulo', 'Mirante da Cidadela', 'covenant-title'],
  ['criacao', 'Pavilhão da Forja', 'covenant-character-creation'],
  ['vale', 'Vale de Aurel', 'covenant-hud'],
  ['cidadela', 'Cidadela Costeira', 'covenant-cidadela-costeira'],
  ['crepusculo', 'Porto ao Crepúsculo', 'covenant-account'],
];

export const CONCRETE_SCENARIOS: readonly ScenarioDefinition[] = CONCRETE_SCENARIO_TUPLES.map(
  ([id, label, slug]) => ({
    id,
    label,
    desktopSrc: `/assets/backgrounds/${slug}-1920.webp`,
    compactSrc: `/assets/backgrounds/${slug}-1280.webp`,
    portraitSrc: `/assets/backgrounds/${slug}-portrait.webp`,
  }),
);

/** Rotas com cenário fixo, que ignoram a escolha manual de Configurações. */
export function resolveLockedRouteScenarioId(url: string): 'criacao' | null {
  const cleanUrl = url.split('?')[0] ?? '/';
  return cleanUrl.startsWith('/personagem') ? 'criacao' : null;
}

export function resolveRouteScenarioId(url: string): ConcreteScenarioId {
  const cleanUrl = url.split('?')[0] ?? '/';
  if (cleanUrl === '' || cleanUrl === '/') {
    return 'titulo';
  }
  const lockedScenario = resolveLockedRouteScenarioId(cleanUrl);
  if (lockedScenario) {
    return lockedScenario;
  }
  if (cleanUrl.startsWith('/mundo') || cleanUrl.startsWith('/combate')) {
    return 'vale';
  }
  return 'portal';
}

function resolveCatalogScenarioId(raw: unknown): ScenarioId {
  const parsed = ScenarioIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_SCENARIO_ID;
}

const SCENARIO_ROTATION_MS = 12000;
const INACTIVE_CLEANUP_MS = 960;
const STORAGE_SCENARIO_KEY = 'covenant_cenario_ativo';
const STORAGE_AUTO_KEY = 'covenant_cenario_auto';

@Injectable({ providedIn: 'root' })
export class ScenarioStore implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly quality = inject(QualityStore);
  private readonly privacy = inject(PrivacyConsentStore);
  private readonly router = inject(Router, { optional: true });

  private readonly activeScenarioSignal = signal<ScenarioId>(this.loadInitialScenario());
  private readonly autoEnabledSignal = signal<boolean>(this.loadInitialAuto());
  private readonly transitioningToCleanupSignal = signal(false);
  private readonly currentUrlSignal = signal<string>(this.router?.url ?? '/');

  readonly scenarios = CONCRETE_SCENARIOS;
  readonly concreteScenarios = CONCRETE_SCENARIOS;
  readonly activeScenario = this.activeScenarioSignal.asReadonly();
  readonly routeScenarioId = computed<ConcreteScenarioId>(() =>
    resolveRouteScenarioId(this.currentUrlSignal()),
  );
  readonly activeScenarioLabel = computed(() => {
    const targetId = this.resolveEffectiveScenarioId();
    return CONCRETE_SCENARIOS.find((item) => item.id === targetId)?.label ?? 'Terraço do Portal';
  });
  readonly autoEnabled = this.autoEnabledSignal.asReadonly();
  readonly keepInactiveAttached = this.transitioningToCleanupSignal.asReadonly();

  private rotationTimer: ReturnType<typeof setInterval> | null = null;
  private cleanupTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onVisibilityChange = () => {
    this.syncRotationTimer();
  };

  constructor() {
    this.router?.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrlSignal.set(event.urlAfterRedirects);
      });

    if (this.isBrowser) {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      this.syncRotationTimer();
    }
  }

  resolveEffectiveScenarioId(securityModalOpen = false): ConcreteScenarioId {
    const lockedScenario = resolveLockedRouteScenarioId(this.currentUrlSignal());
    if (lockedScenario) {
      return lockedScenario;
    }
    const selected = this.activeScenarioSignal();
    if (selected !== 'contextual') {
      return selected;
    }
    if (securityModalOpen) {
      return 'crepusculo';
    }
    return this.routeScenarioId();
  }

  selectScenario(id: ScenarioId, manualInteraction = true): void {
    const validId = resolveCatalogScenarioId(id);
    this.activeScenarioSignal.set(validId);
    this.saveStorage(STORAGE_SCENARIO_KEY, validId);
    this.scheduleInactiveCleanup();

    if (manualInteraction) {
      this.setAutoEnabled(false);
    }
  }

  cycleScenario(): void {
    this.setAutoEnabled(false);
    this.advanceNextScenario();
  }

  toggleAuto(): void {
    const next = !this.autoEnabledSignal();
    if (next && this.activeScenarioSignal() === 'contextual') {
      this.advanceNextScenario();
      this.setAutoEnabled(true);
      return;
    }
    this.setAutoEnabled(next);
    if (next) {
      this.advanceNextScenario();
    }
  }

  setAutoEnabled(enabled: boolean): void {
    this.autoEnabledSignal.set(enabled);
    this.saveStorage(STORAGE_AUTO_KEY, String(enabled));
    this.syncRotationTimer();
  }

  private advanceNextScenario(): void {
    if (this.isBrowser && document.hidden) {
      return;
    }
    const ids = CONCRETE_SCENARIOS.map((item) => item.id);
    const currentIdx = ids.indexOf(this.activeScenarioSignal());
    const nextId = ids[(currentIdx + 1) % ids.length] ?? DEFAULT_SCENARIO_ID;
    this.activeScenarioSignal.set(nextId);
    this.saveStorage(STORAGE_SCENARIO_KEY, nextId);
    this.scheduleInactiveCleanup();
  }

  private syncRotationTimer(): void {
    if (this.rotationTimer !== null) {
      clearInterval(this.rotationTimer);
      this.rotationTimer = null;
    }
    if (
      !this.isBrowser ||
      !this.autoEnabledSignal() ||
      this.activeScenarioSignal() === 'contextual' ||
      document.hidden ||
      CONCRETE_SCENARIOS.length <= 1
    ) {
      return;
    }
    this.rotationTimer = setInterval(() => {
      this.advanceNextScenario();
    }, SCENARIO_ROTATION_MS);
  }

  private scheduleInactiveCleanup(): void {
    if (this.cleanupTimer !== null) {
      clearTimeout(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    if (this.quality.tier() === 'ultra') {
      this.transitioningToCleanupSignal.set(true);
      return;
    }
    this.transitioningToCleanupSignal.set(true);
    this.cleanupTimer = setTimeout(() => {
      this.transitioningToCleanupSignal.set(false);
      this.cleanupTimer = null;
    }, INACTIVE_CLEANUP_MS);
  }

  private loadInitialScenario(): ScenarioId {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) {
      return DEFAULT_SCENARIO_ID;
    }
    try {
      const saved = globalThis.localStorage.getItem(STORAGE_SCENARIO_KEY);
      return resolveCatalogScenarioId(saved);
    } catch {
      return DEFAULT_SCENARIO_ID;
    }
  }

  private loadInitialAuto(): boolean {
    if (!this.isBrowser) {
      return false;
    }
    if (!this.privacy.canPersistFunctionalPreferences()) {
      return false;
    }
    try {
      const saved = globalThis.localStorage.getItem(STORAGE_AUTO_KEY);
      if (saved === 'true' || saved === 'false') {
        return saved === 'true';
      }
    } catch {
      return false;
    }
    return false;
  }

  private saveStorage(key: string, value: string): void {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) {
      return;
    }
    try {
      globalThis.localStorage.setItem(key, value);
    } catch {
      return;
    }
  }

  ngOnDestroy(): void {
    if (this.rotationTimer !== null) {
      clearInterval(this.rotationTimer);
    }
    if (this.cleanupTimer !== null) {
      clearTimeout(this.cleanupTimer);
    }
    if (this.isBrowser) {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
  }
}
