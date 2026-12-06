import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import {
  CHIBI_EYE_COLOR_OPTIONS,
  CHIBI_FACE_OPTIONS,
  CHIBI_HAIR_COLOR_OPTIONS,
  CHIBI_HAIR_OPTIONS,
  CHIBI_OUTFIT_COLOR_OPTIONS,
  CHIBI_SKIN_OPTIONS,
  type ChibiAppearance,
} from '@covenant/shared';
import { ChibiAppearanceStore } from '../../../core/stores/chibi-appearance.store';

type AppearanceKey = keyof ChibiAppearance;

export interface AppearanceSectionOption {
  readonly key: string;
  readonly label: string;
  readonly hex?: string;
}

export interface AppearanceSection {
  readonly key: AppearanceKey;
  readonly label: string;
  readonly options: readonly AppearanceSectionOption[];
}

const SECTION_ROWS: readonly (readonly [
  AppearanceKey,
  string,
  readonly AppearanceSectionOption[],
])[] = [
  ['faceStyle', 'Rosto', CHIBI_FACE_OPTIONS],
  ['hairStyle', 'Cabelo', CHIBI_HAIR_OPTIONS],
  ['skinTone', 'Pele', CHIBI_SKIN_OPTIONS],
  ['hairColor', 'Cor do cabelo', CHIBI_HAIR_COLOR_OPTIONS],
  ['eyeColor', 'Olhos', CHIBI_EYE_COLOR_OPTIONS],
  ['outfitColor', 'Roupa', CHIBI_OUTFIT_COLOR_OPTIONS],
];

export const CHIBI_APPEARANCE_SECTIONS: readonly AppearanceSection[] = SECTION_ROWS.map(
  ([key, label, options]) => ({ key, label, options }),
);

@Component({
  selector: 'cov-chibi-appearance-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chibi-appearance-panel.component.html',
  styleUrl: './chibi-appearance-panel.component.scss',
})
export class ChibiAppearancePanelComponent {
  readonly store = inject(ChibiAppearanceStore);
  readonly sections = CHIBI_APPEARANCE_SECTIONS;
  readonly open = signal(false);
  readonly openChange = output<boolean>();

  toggle(): void {
    const next = !this.open();
    this.open.set(next);
    this.openChange.emit(next);
  }

  isSelected(section: AppearanceKey, optionKey: string): boolean {
    return this.store.appearance()[section] === optionKey;
  }

  choose(section: AppearanceKey, optionKey: string): void {
    this.store.choose(section, optionKey);
  }
}
