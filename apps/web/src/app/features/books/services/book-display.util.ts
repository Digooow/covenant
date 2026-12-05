import type { BookStatus } from '@covenant/shared';

export const BOOK_STATUS_LABELS: Readonly<Record<BookStatus, string>> = {
  DRAFT: 'Rascunho',
  SIGNED: 'Assinado',
  PUBLISHED: 'Publicado',
};

/** Divide o texto em parágrafos por linhas em branco, preservando quebras simples via CSS. */
export function splitBookParagraphs(content: string): readonly string[] {
  return content
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
}
