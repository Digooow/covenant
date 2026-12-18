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
  WORLD_BIOMES,
  WORLD_BIOME_LABELS,
  type WorldMapLayout,
  type WorldPlanarPoint,
  type WorldVector3,
  atlasTerrainLabel,
  describeAtlasTerrain,
} from '@covenant/shared';
import { environment } from '../../../../environments/environment';
import { AuthStore } from '../../../core/stores/auth.store';
import { isTypingTarget } from '../../../shared/dom/typing-target.util';
import { WorldSyncStore } from '../services/world-sync.store';
import {
  findNearestBiome,
  hexIndexOf,
  hexTeleportTarget,
  isWorldBiome,
} from './world-free-flight.model';
import { WorldFreeFlightStore } from './world-free-flight.store';

const READOUT_INTERVAL_MS = 200;

export interface FreeFlightReadout {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly col: number;
  readonly row: number;
  readonly terrain: string;
}

function parseFinite(raw: string): number | null {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * MEL-34: ferramenta de criador em `/mundo/explorar`. Só aparece para ADMIN ou `dev:web`
 * (a mesma regra do mapa); o `world:teleport` do servidor continua checando o papel.
 */
@Component({
  selector: 'cov-world-free-flight-hud',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-free-flight-hud.component.html',
  styleUrl: './world-free-flight-hud.component.scss',
  host: {
    '(window:keydown)': 'onKeydown($event)',
    '(window:keyup)': 'onKeyup($event)',
    '(window:blur)': 'flight.releaseKeys()',
  },
})
export class WorldFreeFlightHudComponent {
  private readonly auth = inject(AuthStore);
  private readonly sync = inject(WorldSyncStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly flight = inject(WorldFreeFlightStore);

  readonly layout = input.required<WorldMapLayout>();
  readonly locate = input<() => WorldVector3 | null>(() => null);

  readonly available = computed(
    () => this.auth.isAdmin() || environment.unlockGameFeaturesWithoutLogin,
  );
  readonly readout = signal<FreeFlightReadout | null>(null);
  readonly notice = signal<string | null>(null);
  readonly biomes = WORLD_BIOMES.map((id) => ({ id, label: WORLD_BIOME_LABELS[id] }));

  constructor() {
    const destroyRef = inject(DestroyRef);
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    effect(() => {
      stop();
      if (!this.flight.active()) return;
      this.refreshReadout();
      timer = setInterval(() => this.refreshReadout(), READOUT_INTERVAL_MS);
    });
    // Sem acesso (logout no meio do voo), o voo acaba e o servidor recoloca o avatar.
    effect(() => {
      if (!this.available() && this.flight.active()) this.land();
    });
    destroyRef.onDestroy(stop);
  }

  toggle(): void {
    if (this.flight.toggle() === 'landed') this.requestLanding();
    this.notice.set(null);
  }

  land(): void {
    this.flight.land();
    this.requestLanding();
  }

  teleportToCoordinates(event: Event, rawX: string, rawZ: string): void {
    event.preventDefault();
    const x = parseFinite(rawX);
    const z = parseFinite(rawZ);
    if (x === null || z === null) {
      this.notice.set('Informe x e z em metros.');
      return;
    }
    this.teleport({ x, z }, `Indo para (${Math.round(x)}, ${Math.round(z)}).`);
  }

  teleportToHex(event: Event, rawCol: string, rawRow: string): void {
    event.preventDefault();
    const col = parseFinite(rawCol);
    const row = parseFinite(rawRow);
    if (col === null || row === null) {
      this.notice.set('Informe a coluna e a linha do hexágono.');
      return;
    }
    this.teleport(
      hexTeleportTarget(this.layout(), col, row),
      `Indo para o hexágono (${col}, ${row}).`,
    );
  }

  teleportToBiome(event: Event, biome: string): void {
    event.preventDefault();
    const origin = this.locate()();
    if (!isWorldBiome(biome) || !origin) return;
    const target = findNearestBiome(this.layout(), origin, biome);
    if (!target) {
      this.notice.set(`Nenhuma área de ${WORLD_BIOME_LABELS[biome]} encontrada.`);
      return;
    }
    this.teleport(target, `Indo para ${WORLD_BIOME_LABELS[biome]} mais próximo.`);
  }

  onKeydown(event: KeyboardEvent): void {
    // Com o mundo minimizado o componente segue vivo fora do DOM; nada de voar.
    if (!this.host.nativeElement.isConnected || !this.available()) return;
    if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
    if (event.repeat) {
      if (this.flight.active()) event.preventDefault();
      return;
    }
    const effectOfKey = this.flight.keydown(event.code);
    if (effectOfKey === null) return;
    event.preventDefault();
    if (effectOfKey === 'landed') this.requestLanding();
  }

  onKeyup(event: KeyboardEvent): void {
    this.flight.keyup(event.code);
  }

  private teleport(target: WorldPlanarPoint, message: string): void {
    this.sync.requestTeleport(target);
    this.notice.set(message);
  }

  private requestLanding(): void {
    const feet = this.locate()();
    if (feet) this.sync.requestTeleport({ x: feet.x, z: feet.z });
  }

  private refreshReadout(): void {
    const feet = this.locate()();
    if (!feet) {
      this.readout.set(null);
      return;
    }
    const hex = hexIndexOf(this.layout(), feet);
    this.readout.set({
      x: Math.round(feet.x),
      y: Math.round(feet.y),
      z: Math.round(feet.z),
      col: hex.col,
      row: hex.row,
      terrain: atlasTerrainLabel(describeAtlasTerrain(this.layout(), feet)),
    });
  }
}
