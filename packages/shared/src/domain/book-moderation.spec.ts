import { describe, expect, it } from 'vitest';
import {
  BOOK_MAX_EXTERNAL_LINKS,
  BOOK_MAX_REPEATED_CHAR_RUN,
  screenTextForSafety,
} from './book-moderation';
import { BookContentSchema, CreateBookDraftSchema } from '../schemas/book.schemas';

describe('book-moderation & unlimited book content', () => {
  it('accepts very long stories without an artificial character cap', () => {
    const longChapter =
      'Nas terras antigas de Porto Alvor, o vento carregava cinzas e promessas.\n'.repeat(1_000);
    expect(longChapter.length).toBeGreaterThan(70_000);
    expect(BookContentSchema.safeParse(longChapter).success).toBe(true);
    expect(
      CreateBookDraftSchema.safeParse({
        title: 'Crônica Interminável',
        content: longChapter,
      }).success,
    ).toBe(true);
  });

  it('rejects invisible bidi/zero-width control characters', () => {
    const result = screenTextForSafety('Texto com \u202E inversão escondida.');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('control_chars');
    }
  });

  it('rejects raw HTML/script vectors', () => {
    const result = screenTextForSafety('História normal com <script>alert(1)</script> embutido.');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('markup_injection');
    }
  });

  it('allows up to the link limit and blocks excessive external links', () => {
    const allowed = Array.from(
      { length: BOOK_MAX_EXTERNAL_LINKS },
      (_, idx) => `https://example.com/${idx}`,
    ).join(' ');
    expect(screenTextForSafety(`Veja ${allowed}`).ok).toBe(true);

    const blocked = `${allowed} https://example.com/extra`;
    const result = screenTextForSafety(`Veja ${blocked}`);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('excessive_links');
    }
  });

  it('blocks excessive repeated character floods', () => {
    const flood = `Começo normal ${'a'.repeat(BOOK_MAX_REPEATED_CHAR_RUN)} fim.`;
    const result = screenTextForSafety(flood);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('character_flood');
    }
  });
});
