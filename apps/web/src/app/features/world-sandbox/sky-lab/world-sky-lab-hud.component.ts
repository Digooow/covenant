import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  type TemperateSeason,
  type WorldMapLayout,
  type WorldPlanarPoint,
  earthCoordinatesAt,
  moonPhaseName,
  moonState,
  worldSeasonAt,
} from '@covenant/shared';
import { environment } from '../../../../environments/environment';
import { AuthStore } from '../../../core/stores/auth.store';
import { isTypingTarget } from '../../../shared/dom/typing-target.util';
import type { HeadingSource } from '../compass/world-heading.reader';
import { WorldFreeFlightStore } from '../free-flight/world-free-flight.store';
import {
  type MoonQuarter,
  type SunMoment,
  atMoonQuarter,
  atSeason,
  atSunMoment,
  formatMinutes,
  localClockAt,
  withLocalDate,
  withLocalMinutes,
} from './world-sky-lab.clock';
import {
  MOON_CHOICES,
  SEASON_CHOICES,
  SUN_MOMENT_CHOICES,
  type SkyLabSlider,
  WEATHER_CHOICES,
  WEATHER_SLIDERS,
} from './world-sky-lab.options';
import { WorldSkyLabStore } from './world-sky-lab.store';

export const SKY_LAB_TOGGLE_CODE = 'KeyT';
const CLOCK_REFRESH_MS = 1_000;
const TORNADO_AHEAD_M = 1_500;
const PLAZA: WorldPlanarPoint = { x: 0, z: 0 };

function numberFrom(event: Event): number {
  return (event.target as HTMLInputElement).valueAsNumber;
}

/**
 * Painel "Céu e clima" do criador (27/12): hora, data, estação, lua e clima de teste, na hora e
 * só na tela de quem mexe. Segue a regra do mapa e do voo livre: ADMIN ou `dev:web`. Fechado,
 * não tem relógio nem elementos na página além do botão.
 */
@Component({
  selector: 'cov-world-sky-lab-hud',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-sky-lab-hud.component.html',
  styleUrl: './world-sky-lab-hud.component.scss',
  host: { '(window:keydown)': 'onKeydown($event)' },
})
export class WorldSkyLabHudComponent {
  private readonly auth = inject(AuthStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly lab = inject(WorldSkyLabStore);
  readonly flight = inject(WorldFreeFlightStore);

  readonly layout = input.required<WorldMapLayout>();
  readonly locate = input<() => WorldPlanarPoint | null>(() => null);
  readonly heading = input<HeadingSource>(() => null);

  readonly sunMoments = SUN_MOMENT_CHOICES;
  readonly weathers = WEATHER_CHOICES;
  readonly seasons = SEASON_CHOICES;
  readonly moons = MOON_CHOICES;

  readonly available = computed(
    () => this.auth.isAdmin() || environment.unlockGameFeaturesWithoutLogin,
  );
  readonly open = signal(false);
  private readonly spot = signal<WorldPlanarPoint>(PLAZA);
  private readonly skyMs = signal(0);
  private readonly earth = computed(() => earthCoordinatesAt(this.layout(), this.spot()));
  readonly clock = computed(() => localClockAt(this.skyMs(), this.earth().lonDeg));
  readonly clockText = computed(() => formatMinutes(this.clock().minutes));
  readonly season = computed(() => worldSeasonAt(this.earth().latDeg, this.skyMs()).temperate);
  readonly moonPhase = computed(() => moonPhaseName(moonState(this.skyMs())));
  readonly sliders = computed(() => {
    const { weather } = this.lab.state();
    if (!weather) return [];
    return WEATHER_SLIDERS.map((slider) => {
      const value = slider.read(weather);
      return { slider, value, text: slider.text(value) };
    });
  });

  constructor() {
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => clearInterval(timer);
    effect(() => {
      stop();
      if (this.open()) timer = setInterval(() => this.refresh(), CLOCK_REFRESH_MS);
    });
    inject(DestroyRef).onDestroy(stop);
  }

  toggle(): void {
    this.refresh();
    this.open.update((open) => !open);
  }

  onTimeInput(event: Event): void {
    this.moveClock(withLocalMinutes(this.skyMs(), this.earth().lonDeg, numberFrom(event)));
  }

  onDateChange(event: Event): void {
    const date = (event.target as HTMLInputElement).value;
    const at = withLocalDate(this.skyMs(), this.earth().lonDeg, date);
    if (at !== null) this.moveClock(at);
  }

  goToSun(moment: SunMoment): void {
    this.moveClock(atSunMoment(this.skyMs(), this.earth(), moment));
  }

  goToSeason(season: TemperateSeason): void {
    this.moveClock(atSeason(this.skyMs(), this.earth(), season));
  }

  goToMoon(quarter: MoonQuarter): void {
    this.moveClock(atMoonQuarter(this.skyMs(), quarter));
  }

  useRealClock(): void {
    this.moveClock(null);
  }

  tune(slider: SkyLabSlider, event: Event): void {
    this.lab.tuneWeather(slider.change(numberFrom(event)));
  }

  toggleTornado(): void {
    if (this.lab.state().tornadoAt) {
      this.lab.placeTornado(null);
      return;
    }
    const from = this.locate()() ?? PLAZA;
    const ahead = this.heading()()?.cameraRad ?? 0;
    this.lab.placeTornado({
      x: from.x + Math.sin(ahead) * TORNADO_AHEAD_M,
      z: from.z + Math.cos(ahead) * TORNADO_AHEAD_M,
    });
  }

  backToReal(): void {
    this.lab.reset();
    this.refresh();
  }

  /** Depois do arrasto com o mouse o foco sai do controle, e W A S D voltam a andar. */
  releaseFocus(event: Event): void {
    (event.target as HTMLElement).blur();
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.code !== SKY_LAB_TOGGLE_CODE || event.repeat || !this.available()) return;
    if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
    // Com o mundo minimizado o componente segue vivo fora do DOM.
    if (!this.host.nativeElement.isConnected) return;
    event.preventDefault();
    this.toggle();
  }

  private moveClock(skyMs: number | null): void {
    this.lab.moveClock(skyMs);
    this.refresh();
  }

  private refresh(): void {
    this.spot.set(this.locate()() ?? PLAZA);
    this.skyMs.set(this.lab.skyNowMs());
  }
}
