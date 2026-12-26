import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { compassLetters, octantLabel } from './world-heading.model';
import { type HeadingSource, injectHeadingSignal } from './world-heading.reader';

/** Desenho da bússola numa caixa de 100 × 100 (unidades do SVG). */
const DIAL = { CENTER: 50, LETTER_RADIUS: 31 } as const;
const TICK_STEP_DEG = 45;
const TICKS: readonly number[] = Array.from({ length: 8 }, (_, index) => index * TICK_STEP_DEG);

function rotation(degrees: number): string {
  return `rotate(${degrees} ${DIAL.CENTER} ${DIAL.CENTER})`;
}

/**
 * Bússola do HUD do mundo: o topo é para onde a câmera olha, as letras N, L, S e O giram
 * com ela e a setinha do meio mostra para onde o herói está virado. Norte = +z, o mesmo
 * "N" do mapa (tecla M).
 */
@Component({
  selector: 'cov-world-compass',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-compass.component.html',
  styleUrl: './world-compass.component.scss',
})
export class WorldCompassComponent {
  readonly read = input<HeadingSource>(() => null);

  readonly heading = injectHeadingSignal(() => this.read());
  readonly ticks = TICKS;

  readonly letters = computed(() =>
    compassLetters(this.heading()?.camera ?? 0, DIAL.CENTER, DIAL.LETTER_RADIUS),
  );
  readonly dialTransform = computed(() => rotation(-(this.heading()?.camera ?? 0)));
  readonly heroTransform = computed(() => {
    const heading = this.heading();
    return rotation(heading ? heading.facing - heading.camera : 0);
  });
  readonly readout = computed(() => {
    const camera = this.heading()?.camera ?? 0;
    return `${octantLabel(camera)} ${camera}°`;
  });
  readonly ariaLabel = computed(() => {
    const heading = this.heading();
    if (!heading) return 'Bússola';
    return `Bússola: câmera para ${octantLabel(heading.camera)} (${heading.camera}°), personagem para ${octantLabel(heading.facing)}`;
  });

  tickTransform(degrees: number): string {
    return rotation(degrees);
  }

  isMajorTick(degrees: number): boolean {
    return degrees % (TICK_STEP_DEG * 2) === 0;
  }
}
