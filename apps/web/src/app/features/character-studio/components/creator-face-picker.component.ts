import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  CHARACTER_BROWS,
  CHARACTER_BROW_LABELS,
  CHARACTER_EARS,
  CHARACTER_EAR_LABELS,
  CHARACTER_EYE_COLORS,
  CHARACTER_EYE_COLOR_HEX,
  CHARACTER_EYE_COLOR_LABELS,
  CHARACTER_EYE_SHAPES,
  CHARACTER_EYE_SHAPE_LABELS,
  CHARACTER_FACE_SHAPES,
  CHARACTER_FACE_SHAPE_LABELS,
  CHARACTER_MOUTHS,
  CHARACTER_MOUTH_LABELS,
  CHARACTER_NOSES,
  CHARACTER_NOSE_LABELS,
  type CharacterAppearance,
  type CharacterEyeColor,
  cycleCharacterChoice,
} from '@covenant/shared';
import { AudioEngineService } from '../../../core/audio/audio-engine.service';
import { CharacterStudioStore } from '../services/character-studio.store';

type FacePieceKey = 'faceShape' | 'nose' | 'mouth' | 'eyeShape' | 'ears' | 'brows';

interface FacePieceRow {
  readonly key: FacePieceKey;
  readonly label: string;
  readonly options: readonly string[];
  readonly labels: Readonly<Record<string, string>>;
}

const FACE_PIECE_ROWS: readonly (readonly [
  FacePieceKey,
  string,
  readonly string[],
  Readonly<Record<string, string>>,
])[] = [
  ['faceShape', 'Rosto', CHARACTER_FACE_SHAPES, CHARACTER_FACE_SHAPE_LABELS],
  ['eyeShape', 'Olhos', CHARACTER_EYE_SHAPES, CHARACTER_EYE_SHAPE_LABELS],
  ['brows', 'Sobrancelhas', CHARACTER_BROWS, CHARACTER_BROW_LABELS],
  ['nose', 'Nariz', CHARACTER_NOSES, CHARACTER_NOSE_LABELS],
  ['mouth', 'Boca', CHARACTER_MOUTHS, CHARACTER_MOUTH_LABELS],
  ['ears', 'Orelhas', CHARACTER_EARS, CHARACTER_EAR_LABELS],
];

@Component({
  selector: 'cov-creator-face-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './creator-face-picker.component.html',
  styleUrl: './creator-appearance-picker.component.scss',
})
export class CreatorFacePickerComponent {
  readonly store = inject(CharacterStudioStore);
  private readonly audioEngine = inject(AudioEngineService);

  readonly rows: readonly FacePieceRow[] = FACE_PIECE_ROWS.map(([key, label, options, labels]) => ({
    key,
    label,
    options,
    labels,
  }));
  readonly eyeColors = CHARACTER_EYE_COLORS.map((key) => ({
    key,
    label: CHARACTER_EYE_COLOR_LABELS[key],
    hex: CHARACTER_EYE_COLOR_HEX[key],
  }));

  valueOf(row: FacePieceRow): string {
    return row.labels[this.store.draftAppearance()[row.key]] ?? '';
  }

  onStep(row: FacePieceRow, step: number): void {
    const next = cycleCharacterChoice(row.options, this.store.draftAppearance()[row.key], step);
    this.store.updateAppearance({ [row.key]: next } as Partial<CharacterAppearance>);
    this.audioEngine.playUiTone('click');
  }

  onEyeColorSelect(eyeColor: CharacterEyeColor): void {
    this.store.updateAppearance({ eyeColor });
    this.audioEngine.playUiTone('click');
  }
}
