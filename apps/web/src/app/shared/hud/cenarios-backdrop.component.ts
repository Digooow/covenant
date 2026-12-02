import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { QualityStore } from '../../core/stores/quality.store';
import { type ScenarioDefinition, ScenarioStore } from '../../core/stores/scenario.store';

const DEFAULT_VIEWPORT_WIDTH_PX = 1280;
const DEFAULT_VIEWPORT_HEIGHT_PX = 720;
const COMPACT_MAX_DEVICE_PX = 1280;

interface ViewportMetrics {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

@Component({
  selector: 'cov-cenarios-backdrop',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cenarios-fundo" aria-hidden="true">
      @for (item of scenarioStore.scenarios; track item.id) {
        <img
          [attr.src]="resolveSrc(item)"
          [attr.data-cenario-id]="item.id"
          [attr.fetchpriority]="item.id === scenarioStore.activeScenario() ? 'high' : 'low'"
          alt=""
          class="cenario-imagem"
          [class.is-active]="item.id === scenarioStore.activeScenario()"
          decoding="async"
        />
      }
      <div class="cenario-vinheta"></div>
    </div>
  `,
})
export class CenariosBackdropComponent implements OnDestroy {
  readonly scenarioStore = inject(ScenarioStore);
  private readonly quality = inject(QualityStore);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly viewport = signal<ViewportMetrics>(this.readViewport());

  private readonly variant = computed<'portrait' | 'compact' | 'full'>(() => {
    const { width, height, pixelRatio } = this.viewport();
    if (height > width) {
      return 'portrait';
    }
    const deviceWidth = width * pixelRatio;
    return this.quality.tier() === 'lite' || deviceWidth <= COMPACT_MAX_DEVICE_PX
      ? 'compact'
      : 'full';
  });

  private readonly onResize = () => {
    this.viewport.set(this.readViewport());
  };

  constructor() {
    if (this.isBrowser) {
      window.addEventListener('resize', this.onResize, { passive: true });
    }
  }

  resolveSrc(item: ScenarioDefinition): string | null {
    const isActive = item.id === this.scenarioStore.activeScenario();
    const shouldAttach =
      isActive || this.quality.tier() === 'ultra' || this.scenarioStore.keepInactiveAttached();
    if (!shouldAttach) {
      return null;
    }
    const variant = this.variant();
    if (variant === 'portrait') {
      return item.portraitSrc;
    }
    return variant === 'compact' ? item.compactSrc : item.desktopSrc;
  }

  ngOnDestroy(): void {
    if (this.isBrowser) {
      window.removeEventListener('resize', this.onResize);
    }
  }

  private readViewport(): ViewportMetrics {
    if (!this.isBrowser) {
      return {
        width: DEFAULT_VIEWPORT_WIDTH_PX,
        height: DEFAULT_VIEWPORT_HEIGHT_PX,
        pixelRatio: 1,
      };
    }
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      pixelRatio: window.devicePixelRatio || 1,
    };
  }
}
