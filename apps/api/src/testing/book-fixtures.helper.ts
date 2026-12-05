import { createHash } from 'node:crypto';
import type {
  BookContentStoragePort,
  LoadedBookContent,
  StoredBookContent,
} from '../modules/books/book-content.storage';
import type { PersistedBook } from '../modules/books/book.repository';

export const BOOK_FIXTURE_ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
export const BOOK_FIXTURE_BOOK_ID = '770e8400-e29b-41d4-a716-446655440000';
export const BOOK_FIXTURE_CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';

export function sha256Of(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export function createPersistedBookFixture(
  overrides?: Partial<PersistedBook>,
): PersistedBook {
  const now = new Date('2026-12-05T12:00:00.000Z');
  return {
    id: BOOK_FIXTURE_BOOK_ID,
    authorAccountId: BOOK_FIXTURE_ACCOUNT_ID,
    authorCharacterName: null,
    title: 'Crônica do Vale',
    status: 'DRAFT',
    revision: 1,
    contentKey: `books/${BOOK_FIXTURE_BOOK_ID}/rev-1-seed.md`,
    contentSha256: sha256Of('Era uma vez um vale silencioso.'),
    wordCount: 6,
    excerpt: 'Era uma vez um vale silencioso.',
    signedAt: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

/** Fake fiel ao contrato (LSP): grava texto em memória e devolve o mesmo SHA-256 do adaptador S3. */
export class InMemoryBookContentStorage implements BookContentStoragePort {
  readonly objects = new Map<string, string>();

  writeContent(key: string, content: string): Promise<StoredBookContent> {
    this.objects.set(key, content);
    return Promise.resolve({
      sha256: sha256Of(content),
      contentLength: Buffer.byteLength(content, 'utf8'),
    });
  }

  readContent(key: string): Promise<LoadedBookContent | null> {
    const content = this.objects.get(key);
    if (content === undefined) {
      return Promise.resolve(null);
    }
    return Promise.resolve({ content, sha256: sha256Of(content) });
  }

  removeContent(key: string): Promise<void> {
    this.objects.delete(key);
    return Promise.resolve();
  }
}
