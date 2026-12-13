import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import {
  HardwareProfileSchema,
  type HardwareProfile,
  type HardwareTier,
  type PerfPreference,
  PerfPreferenceSchema,
} from '@covenant/shared';
import { PrivacyConsentStore } from './privacy-consent.store';

const PERF_STORAGE_KEY = 'covenant_perf_pref';
const PERF_CYCLE: readonly PerfPreference[] = ['auto', 'ultra', 'balanced', 'lite'];
const SOFTWARE_WEBGL_TOKENS = [
  'swiftshader',
  'llvmpipe',
  'softpipe',
  'software rasterizer',
  'mesa offscreen',
  'microsoft basic render driver',
] as const;

const DISCRETE_GPU_TOKENS = [
  'geforce',
  'rtx',
  'gtx',
  'quadro',
  'rx ',
  'intel(r) arc',
  'intel arc',
] as const;
const INTEGRATED_GPU_TOKENS = [
  'intel(r) uhd',
  'intel uhd',
  'intel(r) hd',
  'intel hd graphics',
  'intel(r) iris',
  'intel iris',
  'radeon(tm) graphics',
  'radeon vega',
  'adreno',
  'mali-g',
  'powervr',
] as const;

export function isSoftwareWebGlRenderer(renderer: string | null | undefined): boolean {
  if (!renderer) {
    return false;
  }
  const normalized = renderer.toLowerCase();
  return SOFTWARE_WEBGL_TOKENS.some((token) => normalized.includes(token));
}

export function isIntegratedWebGlRenderer(renderer: string | null | undefined): boolean {
  if (!renderer) {
    return false;
  }
  const normalized = renderer.toLowerCase();
  if (DISCRETE_GPU_TOKENS.some((token) => normalized.includes(token))) {
    return false;
  }
  return INTEGRATED_GPU_TOKENS.some((token) => normalized.includes(token));
}

interface NavigatorWithCapabilities extends Navigator {
  readonly deviceMemory?: number;
  readonly connection?: { readonly saveData?: boolean; readonly effectiveType?: string };
}

@Injectable({ providedIn: 'root' })
export class QualityStore {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly doc = inject(DOCUMENT);
  private readonly privacy = inject(PrivacyConsentStore);
  private softwareRenderer = false;
  private integratedRenderer = false;

  private readonly profileSignal = signal<HardwareProfile>(this.detectInitialProfile());

  readonly profile = this.profileSignal.asReadonly();
  readonly tier = computed<HardwareTier>(() => this.profileSignal().tier);
  readonly preference = computed<PerfPreference>(() => this.profileSignal().preference);
  readonly reducedMotion = computed(() => this.profileSignal().reducedMotion);
  readonly coarsePointer = computed(() => this.profileSignal().coarsePointer);

  readonly badgeLabel = computed(() => {
    const current = this.profileSignal();
    const names: Record<HardwareTier, string> = {
      ultra: 'Ultra',
      balanced: 'Equil.',
      lite: 'Lite',
    };
    return current.preference === 'auto'
      ? `Perf: Auto (${names[current.tier]})`
      : `Perf: ${names[current.tier]}`;
  });

  constructor() {
    effect(() => {
      if (!this.isBrowser) {
        return;
      }
      this.doc.documentElement.dataset['perfTier'] = this.profileSignal().tier;
    });
  }

  setPreference(preference: PerfPreference): void {
    const nextTier = this.resolveTier(preference, this.profileSignal());
    const next = HardwareProfileSchema.parse({
      ...this.profileSignal(),
      preference,
      tier: nextTier,
    });
    this.profileSignal.set(next);
    this.persistPreference(preference);
  }

  cyclePreference(): void {
    const currentIdx = PERF_CYCLE.indexOf(this.profileSignal().preference);
    const next = PERF_CYCLE[(currentIdx + 1) % PERF_CYCLE.length] ?? 'auto';
    this.setPreference(next);
  }

  downgradeAutoTier(): void {
    const current = this.profileSignal();
    if (current.preference !== 'auto' || current.tier === 'lite') {
      return;
    }
    const nextTier: HardwareTier = current.tier === 'ultra' ? 'balanced' : 'lite';
    this.profileSignal.set(
      HardwareProfileSchema.parse({
        ...current,
        tier: nextTier,
      }),
    );
  }

  private detectInitialProfile(): HardwareProfile {
    if (!this.isBrowser) {
      return HardwareProfileSchema.parse({
        tier: 'balanced',
        preference: 'auto',
        reducedMotion: false,
        coarsePointer: false,
        webgl2Supported: false,
        saveData: false,
        deviceMemoryGb: null,
        hardwareConcurrency: null,
      });
    }

    const nav = globalThis.navigator as NavigatorWithCapabilities;
    const match = (query: string) =>
      typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(query).matches : false;
    const reducedMotion = match('(prefers-reduced-motion: reduce)');
    const coarsePointer = match('(pointer: coarse)');
    const saveData = Boolean(nav.connection?.saveData);
    const deviceMemoryGb =
      typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 ? nav.deviceMemory : null;
    const hardwareConcurrency =
      typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
        ? Math.floor(nav.hardwareConcurrency)
        : null;
    const webgl = this.probeWebGl2();
    this.softwareRenderer = webgl.softwareRenderer;
    this.integratedRenderer = webgl.integratedRenderer;
    const webgl2Supported = webgl.supported;
    const preference = this.loadPreference();

    const base = {
      preference,
      reducedMotion,
      coarsePointer,
      webgl2Supported,
      saveData,
      deviceMemoryGb,
      hardwareConcurrency,
    };

    return HardwareProfileSchema.parse({
      ...base,
      tier: this.resolveTier(preference, base),
    });
  }

  private resolveTier(
    preference: PerfPreference,
    probe: Omit<HardwareProfile, 'tier'>,
  ): HardwareTier {
    if (preference !== 'auto') {
      return preference;
    }
    if (
      probe.reducedMotion ||
      probe.saveData ||
      !probe.webgl2Supported ||
      this.softwareRenderer ||
      (probe.deviceMemoryGb !== null && probe.deviceMemoryGb <= 2)
    ) {
      return 'lite';
    }
    if (
      probe.coarsePointer ||
      this.integratedRenderer ||
      (probe.hardwareConcurrency !== null && probe.hardwareConcurrency <= 4) ||
      (probe.deviceMemoryGb !== null && probe.deviceMemoryGb <= 4)
    ) {
      return 'balanced';
    }
    return 'ultra';
  }

  private probeWebGl2(): {
    readonly supported: boolean;
    readonly softwareRenderer: boolean;
    readonly integratedRenderer: boolean;
  } {
    if (typeof WebGL2RenderingContext === 'undefined') {
      return { supported: false, softwareRenderer: false, integratedRenderer: false };
    }
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('webgl2');
      if (!ctx) {
        return { supported: false, softwareRenderer: false, integratedRenderer: false };
      }
      const debugInfo = ctx.getExtension('WEBGL_debug_renderer_info');
      const rawRenderer = debugInfo
        ? ctx.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
        : ctx.getParameter(ctx.RENDERER);
      const renderer = typeof rawRenderer === 'string' ? rawRenderer : '';
      ctx.getExtension('WEBGL_lose_context')?.loseContext();
      return {
        supported: true,
        softwareRenderer: isSoftwareWebGlRenderer(renderer),
        integratedRenderer: isIntegratedWebGlRenderer(renderer),
      };
    } catch {
      return { supported: false, softwareRenderer: false, integratedRenderer: false };
    }
  }

  private loadPreference(): PerfPreference {
    if (!this.privacy.canPersistFunctionalPreferences()) {
      return 'auto';
    }
    try {
      const raw = globalThis.localStorage.getItem(PERF_STORAGE_KEY);
      const parsed = PerfPreferenceSchema.safeParse(raw);
      return parsed.success ? parsed.data : 'auto';
    } catch {
      return 'auto';
    }
  }

  private persistPreference(preference: PerfPreference): void {
    if (!this.isBrowser || !this.privacy.canPersistFunctionalPreferences()) {
      return;
    }
    try {
      globalThis.localStorage.setItem(PERF_STORAGE_KEY, preference);
    } catch {
      return;
    }
  }
}
