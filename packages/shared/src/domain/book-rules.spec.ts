import { describe, expect, it } from 'vitest';
import {
  BOOK_EXCERPT_MAX_LENGTH,
  buildBookContentStorageKey,
  buildBookExcerpt,
  canEditBook,
  canPublishBook,
  canSignBook,
  countBookWords,
  normalizeBookContent,
  sanitizeBookTitle,
} from './book-rules';
import {
  CreateBookDraftSchema,
  ListBooksQuerySchema,
  SignBookSchema,
  UpdateBookDraftSchema,
} from '../schemas/book.schemas';

describe('book rules', () => {
  it('normalizes line endings, control chars and trailing spaces', () => {
    const raw = `  Capítulo I \r\nO vale\u0007 dormia.\t\rFim.  `;
    expect(normalizeBookContent(raw)).toBe('Capítulo I\nO vale dormia.\nFim.');
  });

  it('collapses title whitespace', () => {
    expect(sanitizeBookTitle('  Crônica   do   Vale ')).toBe('Crônica do Vale');
  });

  it('counts words across lines', () => {
    expect(countBookWords('Era uma vez\n\no  vale')).toBe(5);
    expect(countBookWords('   ')).toBe(0);
  });

  it('builds a bounded single-line excerpt', () => {
    expect(buildBookExcerpt('Linha 1\nLinha 2')).toBe('Linha 1 Linha 2');
    const excerpt = buildBookExcerpt('a '.repeat(400));
    expect(excerpt.length).toBeLessThanOrEqual(BOOK_EXCERPT_MAX_LENGTH);
    expect(excerpt.endsWith('…')).toBe(true);
  });

  it('enforces the DRAFT -> SIGNED -> PUBLISHED lifecycle', () => {
    expect(canEditBook('DRAFT')).toBe(true);
    expect(canEditBook('SIGNED')).toBe(false);
    expect(canSignBook('DRAFT')).toBe(true);
    expect(canSignBook('PUBLISHED')).toBe(false);
    expect(canPublishBook('SIGNED')).toBe(true);
    expect(canPublishBook('DRAFT')).toBe(false);
  });

  it('derives revision-scoped storage keys', () => {
    expect(buildBookContentStorageKey('b1', 3, 'n1')).toBe('books/b1/rev-3-n1.md');
  });
});

describe('book schemas', () => {
  const validDraft = { title: 'Crônica do Vale', content: 'Era uma vez um vale silencioso.' };

  it('accepts a valid draft and rejects unknown keys', () => {
    expect(CreateBookDraftSchema.safeParse(validDraft).success).toBe(true);
    expect(CreateBookDraftSchema.safeParse({ ...validDraft, status: 'PUBLISHED' }).success).toBe(
      false,
    );
  });

  it('rejects too short titles and contents', () => {
    expect(CreateBookDraftSchema.safeParse({ ...validDraft, title: 'ab' }).success).toBe(false);
    expect(CreateBookDraftSchema.safeParse({ ...validDraft, content: 'curto' }).success).toBe(
      false,
    );
  });

  it('requires an expected revision on updates', () => {
    expect(UpdateBookDraftSchema.safeParse(validDraft).success).toBe(false);
    expect(UpdateBookDraftSchema.safeParse({ ...validDraft, expectedRevision: 1 }).success).toBe(
      true,
    );
  });

  it('requires a character uuid to sign', () => {
    expect(SignBookSchema.safeParse({ characterId: 'x' }).success).toBe(false);
  });

  it('caps pagination', () => {
    expect(ListBooksQuerySchema.parse({})).toEqual({ limit: 12, offset: 0 });
    expect(ListBooksQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
  });
});
