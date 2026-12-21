import type { BookModerationStatus, BookStatus } from '@covenant/shared';

export const BOOK_STATUS_LABELS: Readonly<Record<BookStatus, string>> = {
  DRAFT: 'Rascunho',
  SIGNED: 'Assinado',
  PUBLISHED: 'Publicado',
};

export const BOOK_MODERATION_LABELS: Readonly<Record<BookModerationStatus, string>> = {
  NOT_SUBMITTED: 'Rascunho privado',
  PENDING_REVIEW: 'Aguardando moderação',
  APPROVED: 'Publicado',
  REJECTED: 'Rejeitado pela moderação',
  ARCHIVED: 'Arquivado pela moderação',
};

export function formatBookStatusLabel(
  status: BookStatus,
  moderationStatus: BookModerationStatus,
): string {
  if (status === 'PUBLISHED') {
    return BOOK_MODERATION_LABELS[moderationStatus];
  }
  return BOOK_STATUS_LABELS[status];
}

export function splitBookParagraphs(content: string): readonly string[] {
  return content
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
}
