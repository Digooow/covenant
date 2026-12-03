import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  CHARACTER_ATTRIBUTES_META,
  CHARACTER_INITIAL_ATTRIBUTE_POOL,
  CHARACTER_INITIAL_PRESETS,
  type CharacterAttributeKey,
} from '@covenant/shared';
import { AudioEngineService } from '../../../core/audio/audio-engine.service';
import { CharacterStudioStore } from '../services/character-studio.store';
import { StudioPanelCornersComponent } from './studio-panel-corners.component';

@Component({
  selector: 'cov-creator-attributes-panel',
  imports: [StudioPanelCornersComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './creator-attributes-panel.component.html',
  styleUrl: './creator-attributes-panel.component.scss',
})
export class CreatorAttributesPanelComponent {
  readonly Math = Math;
  readonly store = inject(CharacterStudioStore);
  private readonly audioEngine = inject(AudioEngineService);

  readonly initialPool = CHARACTER_INITIAL_ATTRIBUTE_POOL;
  readonly attributesMeta = CHARACTER_ATTRIBUTES_META;
  readonly presets = CHARACTER_INITIAL_PRESETS;

  onStepAttribute(key: CharacterAttributeKey, delta: number): void {
    this.store.adjustInitialPoint(key, delta);
    this.audioEngine.playUiTone('click');
  }

  isPresetActive(presetKey: 'balanced' | 'vanguard' | 'arcanist'): boolean {
    const preset = this.presets.find((item) => item.key === presetKey);
    if (!preset) return false;
    const current = this.store.draftAllocation();
    return this.attributesMeta.every((meta) => current[meta.key] === preset.allocation[meta.key]);
  }
}
