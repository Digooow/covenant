import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_AUDIO_LOW_VOLUME_RATIO,
  BackgroundAudioModeSchema,
  resolveBackgroundVolumeFactor,
} from './audio.schemas';

describe('modo de áudio em segundo plano', () => {
  it('mantém volume cheio enquanto a janela está em primeiro plano', () => {
    expect(resolveBackgroundVolumeFactor('off', false)).toBe(1);
    expect(resolveBackgroundVolumeFactor('low', false)).toBe(1);
    expect(resolveBackgroundVolumeFactor('keep', false)).toBe(1);
  });

  it('desliga, baixa para 25% ou mantém o volume em segundo plano', () => {
    expect(resolveBackgroundVolumeFactor('off', true)).toBe(0);
    expect(resolveBackgroundVolumeFactor('low', true)).toBe(BACKGROUND_AUDIO_LOW_VOLUME_RATIO);
    expect(resolveBackgroundVolumeFactor('keep', true)).toBe(1);
  });

  it('rejeita modos desconhecidos', () => {
    expect(BackgroundAudioModeSchema.safeParse('mute').success).toBe(false);
    expect(BackgroundAudioModeSchema.parse('low')).toBe('low');
  });
});
