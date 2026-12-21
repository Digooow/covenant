export const BOOK_STATUSES = ['DRAFT', 'SIGNED', 'PUBLISHED'] as const;
export type BookStatus = (typeof BOOK_STATUSES)[number];

export const BOOK_MODERATION_STATUSES = [
  'NOT_SUBMITTED',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'ARCHIVED',
] as const;
export type BookModerationStatus = (typeof BOOK_MODERATION_STATUSES)[number];

export const BOOK_MODERATION_ACTIONS = ['approve', 'reject', 'return_to_draft', 'archive'] as const;
export type BookModerationAction = (typeof BOOK_MODERATION_ACTIONS)[number];

export const BOOK_TITLE_MIN_LENGTH = 3;
export const BOOK_TITLE_MAX_LENGTH = 80;
export const BOOK_CONTENT_MIN_LENGTH = 20;
export const BOOK_EXCERPT_MAX_LENGTH = 180;
export const BOOK_MODERATION_NOTE_MAX_LENGTH = 400;
export const BOOK_REPORT_REASON_MIN_LENGTH = 10;
export const BOOK_REPORT_REASON_MAX_LENGTH = 300;
export const BOOK_LIST_DEFAULT_LIMIT = 12;
export const BOOK_LIST_MAX_LIMIT = 30;
export const BOOK_CONTENT_TYPE = 'text/markdown; charset=utf-8';
/** Limite de transporte HTTP (Express) por requisição de livro; não há teto editorial de caracteres ou obras. */
export const BOOK_JSON_BODY_LIMIT = '4mb';

const LINE_FEED_CODE = 10;
const TAB_CODE = 9;
const FIRST_PRINTABLE_CODE = 32;
const DELETE_CODE = 127;

const EDITABLE_STATUSES: ReadonlySet<BookStatus> = new Set(['DRAFT']);

function isAllowedContentChar(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  if (code === LINE_FEED_CODE || code === TAB_CODE) {
    return true;
  }
  return code >= FIRST_PRINTABLE_CODE && code !== DELETE_CODE;
}

export function sanitizeBookTitle(raw: string): string {
  return raw.trim().replaceAll(/\s+/g, ' ');
}

export function normalizeBookContent(raw: string): string {
  const unixLines = raw.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  const printable = Array.from(unixLines)
    .filter((char) => isAllowedContentChar(char))
    .join('');
  return printable
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

export function countBookWords(content: string): number {
  return content.split(/\s+/).filter((token) => token.length > 0).length;
}

export function buildBookExcerpt(content: string): string {
  const flattened = content.replaceAll(/\s+/g, ' ').trim();
  if (flattened.length <= BOOK_EXCERPT_MAX_LENGTH) {
    return flattened;
  }
  return `${flattened.slice(0, BOOK_EXCERPT_MAX_LENGTH - 1).trimEnd()}…`;
}

export function canEditBook(status: BookStatus): boolean {
  return EDITABLE_STATUSES.has(status);
}

export function canSignBook(status: BookStatus): boolean {
  return status === 'DRAFT';
}

export function canPublishBook(status: BookStatus): boolean {
  return status === 'SIGNED';
}

export function buildBookContentStorageKey(
  bookId: string,
  revision: number,
  nonce: string,
): string {
  return `books/${bookId}/rev-${revision}-${nonce}.md`;
}
