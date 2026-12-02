import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthStore } from '../../core/stores/auth.store';
import { CovenantCrestMarkComponent } from '../../shared/components/covenant-crest-mark.component';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { RequiresAccountDirective } from '../../shared/directives/requires-account.directive';
import { WorldAudioPanelComponent } from '../../shared/hud/world-audio-panel.component';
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

const HOTBAR_SLOTS: readonly HudSlotMeta[] = mapSlotTuples([
  ['1', 'Golpe Ascendente', 'icon-sword'],
  ['2', 'Postura Defensiva', 'icon-shield'],
  ['3', 'Frasco de Éter', 'icon-potion'],
  ['4', 'Duelo Tático', 'icon-arena'],
  ['5', 'Selo Arcano', 'icon-amulet'],
  ['6', 'Aliança de Guilda', 'icon-ring'],
  ['7', 'Rastrear Rota', 'icon-compass'],
  ['8', 'Missões do Vale', 'icon-quest'],
  ['9', 'Chave do Santuário', 'icon-key'],
  ['0', 'Mapa Hexagonal', 'icon-map'],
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
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './under-construction.component.html',
  styleUrl: './under-construction.component.scss',
})
export class UnderConstructionComponent {
  readonly auth = inject(AuthStore);
  private readonly route = inject(ActivatedRoute);

  private readonly routeData = toSignal(this.route.data, {
    initialValue: this.route.snapshot.data,
  });

  readonly tabs = UNDER_CONSTRUCTION_TABS;
  readonly gearLeft = GEAR_LEFT_SLOTS;
  readonly gearRight = GEAR_RIGHT_SLOTS;
  readonly hotbarSlots = HOTBAR_SLOTS;
  readonly activeHotbarKey = signal('1');

  readonly module = computed<UnderConstructionModuleConfig>(
    () => UNDER_CONSTRUCTION_MODULES[resolveModuleId(this.routeData()['moduleId'])],
  );

  selectHotbarSlot(key: string): void {
    this.activeHotbarKey.set(key);
  }
}
