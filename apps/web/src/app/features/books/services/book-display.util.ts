import type { BookStatus } from '@covenant/shared';

export const BOOK_STATUS_LABELS: Readonly<Record<BookStatus, string>> = {
  DRAFT: 'Rascunho',
  SIGNED: 'Assinado',
  PUBLISHED: 'Publicado',
};

export function splitBookParagraphs(content: string): readonly string[] {
  return content
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
}
