import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import {
  CHARACTER_EMERGENT_ARCHETYPES,
  CHARACTER_PROFESSION_GROUPS,
  CHARACTER_SKILL_NODES,
} from '@covenant/shared';

type ReferenceTab = 'archetypes' | 'professions' | 'skills';

@Component({
  selector: 'cov-character-paths-reference',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './character-paths-reference.component.html',
  styleUrl: './character-paths-reference.component.scss',
})
export class CharacterPathsReferenceComponent {
  readonly archetypes = CHARACTER_EMERGENT_ARCHETYPES;
  readonly professionGroups = CHARACTER_PROFESSION_GROUPS;
  readonly skillPreviewNodes = CHARACTER_SKILL_NODES.filter((node) => node.trainable);
  readonly activeTab = signal<ReferenceTab>('archetypes');

  setTab(tab: ReferenceTab): void {
    this.activeTab.set(tab);
  }

  skillLabel(skillId: string): string {
    return CHARACTER_SKILL_NODES.find((node) => node.id === skillId)?.label ?? skillId;
  }
}
