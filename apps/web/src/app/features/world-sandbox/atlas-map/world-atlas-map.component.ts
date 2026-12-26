import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  ATLAS_MAP_BIOME_COLORS,
  ATLAS_MAP_WATER_COLOR,
  ATLAS_MAP_WATER_LABEL,
  WORLD_BIOMES,
  WORLD_BIOME_LABELS,
  type AtlasMapColor,
  type WorldMapLayout,
  type WorldPlanarPoint,
  atlasTerrainLabel,
  describeAtlasTerrain,
  worldSpawnPosition,
} from '@covenant/shared';
import { DialogLightDismissDirective } from '../../../shared/directives/dialog-light-dismiss.directive';
import { type HeadingSource, injectHeadingSignal } from '../compass/world-heading.reader';
import { AtlasMapPainter } from './world-atlas-map.painter';
import {
  type AtlasMapFraction,
  type AtlasMapViewKind,
  atlasFractionOf,
  atlasPointAt,
} from './world-atlas-map.model';
import { AtlasMapRasterStore } from './world-atlas-map.store';

export interface AtlasMapPeer {
  readonly name: string;
  readonly point: WorldPlanarPoint;
}

interface AtlasMapMarker {
  readonly label: string;
  readonly fraction: AtlasMapFraction;
}

const PERCENT = 100;

const VIEW_TABS: ReadonlyArray<readonly [AtlasMapViewKind, string]> = [
  ['mundo', 'Mundo inteiro'],
  ['arredores', 'Arredores (1 km)'],
];

function cssColor([red, green, blue]: AtlasMapColor): string {
  return `rgb(${red} ${green} ${blue})`;
}

const LEGEND: ReadonlyArray<readonly [string, string]> = [
  ...WORLD_BIOMES.map(
    (biome) => [WORLD_BIOME_LABELS[biome], cssColor(ATLAS_MAP_BIOME_COLORS[biome])] as const,
  ),
  [ATLAS_MAP_WATER_LABEL, cssColor(ATLAS_MAP_WATER_COLOR)],
];

@Component({
  selector: 'cov-world-atlas-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogLightDismissDirective],
  templateUrl: './world-atlas-map.component.html',
  styleUrl: './world-atlas-map.component.scss',
})
export class WorldAtlasMapComponent {
  readonly layout = input.required<WorldMapLayout>();
  readonly player = input<WorldPlanarPoint | null>(null);
  readonly peers = input<readonly AtlasMapPeer[]>([]);
  /** Direção do herói lida a cada quadro: vira a setinha "Você" (norte = topo do mapa). */
  readonly readHeading = input<HeadingSource>(() => null);

  readonly teleport = output<WorldPlanarPoint>();
  readonly closed = output<void>();

  readonly tabs = VIEW_TABS;
  readonly legend = LEGEND;
  readonly viewKind = signal<AtlasMapViewKind>('mundo');
  readonly progress = signal(0);
  readonly hoverLabel = signal<string | null>(null);

  private readonly store = inject(AtlasMapRasterStore);
  readonly raster = computed(() => {
    this.store.revision();
    return this.store.cacheFor(this.layout()).rasterFor(
      this.viewKind(),
      untracked(() => this.player()),
    );
  });
  readonly playerMarker = computed(() => this.markerFor('Você', this.player()));
  private readonly heading = injectHeadingSignal(() => this.readHeading());
  /** `null` sem direção conhecida: aí o jogador aparece como bolinha, não como seta. */
  readonly playerTransform = computed(() => {
    const facing = this.heading()?.facing;
    return facing === undefined ? null : `translate(-50%, -50%) rotate(${facing}deg)`;
  });
  readonly spawnMarker = computed(() => {
    const spawn = worldSpawnPosition(this.layout());
    return this.markerFor('Praça de Porto Alvor', { x: spawn.x, z: spawn.z });
  });
  readonly peerMarkers = computed(() =>
    this.peers()
      .map((peer) => this.markerFor(peer.name, peer.point))
      .filter((marker): marker is AtlasMapMarker => marker !== null),
  );

  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('atlasDialogEl');
  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('atlasCanvas');
  private readonly painter = new AtlasMapPainter();

  constructor() {
    effect(() => {
      const dialog = this.dialogRef()?.nativeElement;
      // showModal() lança InvalidStateError num <dialog> fora do documento.
      if (dialog?.isConnected && !dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    });
    effect(() => {
      const layout = this.layout();
      untracked(() => void this.store.prepare(layout));
    });
    effect(() => {
      const canvas = this.canvasRef()?.nativeElement;
      this.raster();
      if (canvas) untracked(() => this.startPainting(canvas));
    });
    inject(DestroyRef).onDestroy(() => this.painter.stop());
  }

  percentOf(value: number): number {
    return value * PERCENT;
  }

  onNativeClose(): void {
    this.closed.emit();
  }

  onMapPointer(event: PointerEvent): void {
    this.hoverLabel.set(this.describe(this.pointAt(event)));
  }

  onMapLeave(): void {
    this.hoverLabel.set(null);
  }

  onMapClick(event: MouseEvent): void {
    this.teleport.emit(this.pointAt(event));
  }

  private pointAt(event: MouseEvent): WorldPlanarPoint {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const fraction = {
      u: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
      v: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)),
    };
    return atlasPointAt(this.raster().view, fraction);
  }

  private describe(point: WorldPlanarPoint): string {
    const label = atlasTerrainLabel(describeAtlasTerrain(this.layout(), point));
    return `${label} · x ${Math.round(point.x)} · z ${Math.round(point.z)}`;
  }

  private markerFor(label: string, point: WorldPlanarPoint | null): AtlasMapMarker | null {
    if (!point) return null;
    const fraction = atlasFractionOf(this.layout(), this.raster().view, point);
    return fraction ? { label, fraction } : null;
  }

  private startPainting(canvas: HTMLCanvasElement): void {
    const raster = this.raster();
    const { pixels } = raster.view;
    canvas.width = pixels;
    canvas.height = pixels;
    const context = canvas.getContext('2d');
    this.painter.start(raster, () => {
      context?.putImageData(new ImageData(raster.rgba, pixels, pixels), 0, 0);
      this.progress.set(raster.progress);
      this.store.remember(raster);
    });
  }
}
