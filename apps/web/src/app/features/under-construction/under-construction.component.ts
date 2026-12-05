import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ActiveCharacterStore } from '../../core/stores/active-character.store';
import { AuthStore } from '../../core/stores/auth.store';
import { CovenantCrestMarkComponent } from '../../shared/components/covenant-crest-mark.component';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { RequiresAccountDirective } from '../../shared/directives/requires-account.directive';
import { WorldAudioPanelComponent } from '../../shared/hud/world-audio-panel.component';
import { WorldSystemsSidebarComponent } from './components/world-systems-sidebar.component';
import {
  UNDER_CONSTRUCTION_MODULES,
  UNDER_CONSTRUCTION_TABS,
  type UnderConstructionModuleConfig,
  type UnderConstructionModuleId,
} from './under-construction.data';

interface HudSlotMeta {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly active?: boolean;
  readonly locked?: boolean;
}

type SlotTuple = readonly [key: string, label: string, icon: string];

function mapSlotTuples(tuples: readonly SlotTuple[]): readonly HudSlotMeta[] {
  return tuples.map(([key, label, icon]) => ({ key, label, icon }));
}

const GEAR_LEFT_SLOTS: readonly HudSlotMeta[] = mapSlotTuples([
  ['helmet', 'Elmo do Viajante', 'icon-helmet'],
  ['chestplate', 'Peitoral de Couro', 'icon-chestplate'],
  ['gloves', 'Luvas Táticas', 'icon-gloves'],
  ['boots', 'Botas de Marcha', 'icon-boots'],
]);

const GEAR_RIGHT_SLOTS: readonly HudSlotMeta[] = mapSlotTuples([
  ['amulet', 'Amuleto Solar', 'icon-amulet'],
  ['ring', 'Anel do Pacto', 'icon-ring'],
  ['sword', 'Lâmina Inicial', 'icon-sword'],
  ['shield', 'Escudo de Carvalho', 'icon-shield'],
]);

/** Hotbar exclusiva para magias, habilidades e consumíveis; menus vivem na barra lateral de sistemas. */
const HOTBAR_SLOTS: readonly HudSlotMeta[] = mapSlotTuples([
  ['1', 'Golpe Ascendente', 'icon-sword'],
  ['2', 'Postura Defensiva', 'icon-shield'],
  ['3', 'Frasco de Éter', 'icon-potion'],
  ['4', 'Investida Veloz', 'icon-boots'],
  ['5', 'Selo Arcano', 'icon-amulet'],
  ['6', 'Barreira de Mana', 'icon-mana'],
  ['7', 'Fôlego Renovado', 'icon-stamina'],
  ['8', 'Poção de Vida', 'icon-health'],
  ['9', 'Runa do Pacto', 'icon-ring'],
  ['0', 'Punho de Ferro', 'icon-gloves'],
]).map((slot, index) => ({ ...slot, active: index === 0 }));

function resolveModuleId(raw: unknown): UnderConstructionModuleId {
  return raw === 'combat' ? 'combat' : 'world';
}

@Component({
  selector: 'cov-under-construction',
  imports: [
    RouterLink,
    RequiresAccountDirective,
    CovMainHeadingDirective,
    CovenantCrestMarkComponent,
    WorldAudioPanelComponent,
    WorldSystemsSidebarComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './under-construction.component.html',
  styleUrl: './under-construction.component.scss',
})
export class UnderConstructionComponent {
  readonly auth = inject(AuthStore);
  private readonly roster = inject(ActiveCharacterStore);
  private readonly route = inject(ActivatedRoute);

  private readonly routeData = toSignal(this.route.data, {
    initialValue: this.route.snapshot.data,
  });

  readonly tabs = UNDER_CONSTRUCTION_TABS;
  readonly gearLeft = GEAR_LEFT_SLOTS;
  readonly gearRight = GEAR_RIGHT_SLOTS;
  readonly hotbarSlots = HOTBAR_SLOTS;
  readonly activeHotbarKey = signal('1');

  readonly heroName = computed(
    () => this.roster.activeCharacter()?.name ?? this.auth.account()?.username ?? 'Viajante Livre',
  );

  readonly module = computed<UnderConstructionModuleConfig>(
    () => UNDER_CONSTRUCTION_MODULES[resolveModuleId(this.routeData()['moduleId'])],
  );

  constructor() {
    this.roster.ensureLoaded();
  }

  selectHotbarSlot(key: string): void {
    this.activeHotbarKey.set(key);
  }
}
