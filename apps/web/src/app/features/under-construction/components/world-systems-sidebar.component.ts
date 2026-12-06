import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { HudLayoutStore } from '../../../core/stores/hud-layout.store';

type WorldSystemId =
  'character' | 'inventory' | 'map' | 'quests' | 'friends' | 'guild' | 'settings';

interface WorldSystemEntry {
  readonly id: WorldSystemId;
  readonly label: string;
  readonly icon: string;
  readonly route: string | null;
}

type WorldSystemTuple = readonly [WorldSystemId, string, string, string | null];

const CHARACTER_STUDIO_ROUTE = '/personagem';

const WORLD_SYSTEMS: readonly WorldSystemEntry[] = (
  [
    ['character', 'Personagem & Atributos', 'icon-helmet', CHARACTER_STUDIO_ROUTE],
    ['inventory', 'Inventário', 'icon-backpack', null],
    ['map', 'Mapa', 'icon-map', null],
    ['quests', 'Missões', 'icon-quest', null],
    ['friends', 'Amigos', 'icon-friends', null],
    ['guild', 'Guilda', 'icon-guild', null],
    ['settings', 'Configurações', 'icon-settings', null],
  ] as const satisfies readonly WorldSystemTuple[]
).map(([id, label, icon, route]) => ({ id, label, icon: `/assets/icons/${icon}.png`, route }));

/**
 * Barra lateral retrátil com os menus de sistema do gameplay. Fica recolhida numa aba
 * discreta, abre ao passar o mouse (ou ao focar pelo teclado) e pode ser fixada.
 */
@Component({
  selector: 'cov-world-systems-sidebar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-systems-sidebar.component.html',
  styleUrl: './world-systems-sidebar.component.scss',
})
export class WorldSystemsSidebarComponent {
  readonly layout = inject(HudLayoutStore);
  private readonly router = inject(Router);

  readonly systems = WORLD_SYSTEMS;
  readonly hovered = signal(false);
  readonly focused = signal(false);
  readonly notice = signal<string | null>(null);

  readonly expanded = computed(
    () => this.layout.systemsSidebarPinned() || this.hovered() || this.focused(),
  );

  onMouseEnter(): void {
    this.hovered.set(true);
  }

  onMouseLeave(): void {
    this.hovered.set(false);
  }

  /** Só o foco por teclado mantém a barra aberta; o clique do mouse segue o hover. */
  onFocusIn(event: FocusEvent): void {
    const target = event.target;
    if (target instanceof Element && target.matches(':focus-visible')) {
      this.focused.set(true);
    }
  }

  onFocusOut(event: FocusEvent): void {
    const host = event.currentTarget;
    const next = event.relatedTarget;
    if (host instanceof Node && next instanceof Node && host.contains(next)) {
      return;
    }
    this.focused.set(false);
  }

  openSystem(entry: WorldSystemEntry): void {
    if (entry.route) {
      void this.router.navigateByUrl(entry.route);
      return;
    }
    if (entry.id === 'settings') {
      this.notice.set(null);
      this.layout.requestSettingsMenu();
      return;
    }
    this.notice.set(`${entry.label}: em construção`);
  }
}
