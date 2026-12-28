import { Injectable, computed, signal } from '@angular/core';
import type { WorldPlanarPoint, WorldWeatherCondition } from '@covenant/shared';
import type {
  SkyLabSource,
  SkyLabState,
  SkyLabWeather,
} from '../../../core/engine-ports/world-sky-lab.port';
import { readSkyDebugOverrides } from '../services/world-sky-debug';
import { REAL_SKY, skyLabFromDebug, skyLabPreset } from '../services/world-sky-lab.model';

/**
 * Hora e clima de teste do criador. Fica só nesta aba: o renderer lê `read()` a cada quadro e
 * nada vai ao servidor. Começa pelos atalhos `?ceuHora=` e `?clima=`, se vierem na URL.
 */
@Injectable()
export class WorldSkyLabStore implements SkyLabSource {
  private readonly stateSignal = signal<SkyLabState>(
    skyLabFromDebug(readSkyDebugOverrides(Date.now())),
  );

  readonly state = this.stateSignal.asReadonly();
  readonly testing = computed(() => {
    const { clockOffsetMs, weather, tornadoAt, frozenWater } = this.stateSignal();
    return clockOffsetMs !== 0 || weather !== null || tornadoAt !== null || frozenWater;
  });

  readonly read = (): SkyLabState => this.stateSignal();

  skyNowMs(): number {
    return Date.now() + this.stateSignal().clockOffsetMs;
  }

  /** Põe o céu neste instante; ele continua andando a partir dali. Nulo volta ao relógio. */
  moveClock(skyMs: number | null): void {
    this.patch({ clockOffsetMs: skyMs === null ? 0 : skyMs - Date.now() });
  }

  chooseWeather(condition: WorldWeatherCondition | null): void {
    this.patch({ weather: condition ? skyLabPreset(condition) : null });
  }

  tuneWeather(change: Partial<SkyLabWeather>): void {
    const { weather } = this.stateSignal();
    if (weather) this.patch({ weather: { ...weather, ...change } });
  }

  placeTornado(point: WorldPlanarPoint | null): void {
    this.patch({ tornadoAt: point });
  }

  toggleFrozenWater(): void {
    this.patch({ frozenWater: !this.stateSignal().frozenWater });
  }

  reset(): void {
    this.stateSignal.set(REAL_SKY);
  }

  private patch(change: Partial<SkyLabState>): void {
    this.stateSignal.update((state) => ({ ...state, ...change }));
  }
}
