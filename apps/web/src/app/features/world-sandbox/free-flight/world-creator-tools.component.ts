import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import type { WorldMapLayout, WorldVector3 } from '@covenant/shared';
import { WorldAtlasMapLauncherComponent } from '../atlas-map/world-atlas-map-launcher.component';
import { type HeadingSource } from '../compass/world-heading.reader';
import { WorldFreeFlightHudComponent } from './world-free-flight-hud.component';
import { WorldFreeFlightStore } from './world-free-flight.store';

/**
 * Ferramentas do criador em `/mundo/explorar`: mapa com teleporte e voo livre (MEL-34).
 * Cada uma checa sozinha se a conta é ADMIN ou `dev:web`. A página entrega `flight`
 * ao renderer, que lê o estado do voo a cada quadro.
 */
@Component({
  selector: 'cov-world-creator-tools',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WorldAtlasMapLauncherComponent, WorldFreeFlightHudComponent],
  providers: [WorldFreeFlightStore],
  template: `
    <cov-world-atlas-map-launcher [layout]="layout()" [locate]="locate()" [heading]="heading()" />
    <cov-world-free-flight-hud [layout]="layout()" [locate]="locate()" />
  `,
  styles: ':host { display: contents; }',
})
export class WorldCreatorToolsComponent {
  readonly flight = inject(WorldFreeFlightStore);
  readonly layout = input.required<WorldMapLayout>();
  readonly locate = input<() => WorldVector3 | null>(() => null);
  readonly heading = input<HeadingSource>(() => null);
}
