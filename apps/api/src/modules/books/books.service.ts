import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  type AccountRole,
  type BookDetail,
  type BookListResponse,
  BookListResponseSchema,
  type CreateBookDraftInput,
  type ListBooksQuery,
  type ReportBookInput,
  type SignBookInput,
  type UpdateBookDraftInput,
  buildBookContentStorageKey,
  buildBookExcerpt,
  countBookWords,
  formatUnknownError,
  normalizeBookContent,
  sanitizeBookTitle,
} from '@covenant/shared';
import { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import {
  BOOK_CONTENT_STORAGE_PORT,
  type BookContentStoragePort,
} from './book-content.storage';
import { BookModerationRepository } from './book-moderation.repository';
import { toBookDetail, toBookSummary } from './book.mapper';
import { classifyBookMutationMiss } from './book-mutation.util';
import {
  type BookContentSnapshot,
  type BookMutationResult,
  type BookPage,
  BookRepository,
  type PersistedBook,
} from './book.repository';

const LOG_CONTEXT = 'BooksService';
const BOOK_NOT_FOUND_MESSAGE = 'Livro não encontrado para esta conta.';

type AppliedMutation = Extract<BookMutationResult, { status: 'applied' }>;

function assertApplied(result: BookMutationResult): AppliedMutation {
  switch (result.status) {
    case 'applied':
      return result;
    case 'not_found':
      throw new NotFoundException(BOOK_NOT_FOUND_MESSAGE);
    case 'character_not_found':
      throw new NotFoundException('Personagem não encontrado para esta conta.');
    case 'invalid_state':
      throw new ConflictException(
        `Operação indisponível para um livro com status ${result.currentStatus}.`,
      );
    case 'revision_conflict':
      throw new ConflictException(
        `O rascunho foi alterado em outra sessão (revisão atual ${result.currentRevision}). Recarregue antes de salvar.`,
      );
  }
}

@Injectable()
export class BooksService {
  constructor(
    private readonly bookRepository: BookRepository,
    @Inject(BOOK_CONTENT_STORAGE_PORT)
    private readonly contentStorage: BookContentStoragePort,
    private readonly logger: StructuredLoggerService,
    @Optional()
    private readonly moderationRepository?: BookModerationRepository,
    @Optional() private readonly auditTrail?: AuditTrailService,
  ) {}

  async listLibrary(
    accountId: string,
    query: ListBooksQuery,
  ): Promise<BookListResponse> {
    const page = await this.bookRepository.findPublishedPage(query);
    return this.toListResponse(page, accountId, query);
  }

  async listAuthored(
    accountId: string,
    query: ListBooksQuery,
  ): Promise<BookListResponse> {
    const page = await this.bookRepository.findAuthorPage(accountId, query);
    return this.toListResponse(page, accountId, query);
  }

  async getBook(
    accountId: string,
    bookId: string,
    actorRole: AccountRole = 'PLAYER',
  ): Promise<BookDetail> {
    const isModerator = actorRole === 'MODERATOR' || actorRole === 'ADMIN';
    const record = await this.bookRepository.findReadable(
      bookId,
      accountId,
      isModerator,
    );
    if (!record) {
      throw new NotFoundException(BOOK_NOT_FOUND_MESSAGE);
    }
    return this.withContent(record, accountId);
  }

  async createDraft(
    accountId: string,
    input: CreateBookDraftInput,
  ): Promise<BookDetail> {
    const bookId = randomUUID();
    const content = normalizeBookContent(input.content);
    const snapshot = await this.storeRevision(bookId, 1, input.title, content);
    const result = await this.persistOrDiscard(snapshot.contentKey, () =>
      this.bookRepository.createDraft({ bookId, accountId, ...snapshot }),
    );
    return toBookDetail(result.book, accountId, content);
  }

  async updateDraft(
    accountId: string,
    bookId: string,
    input: UpdateBookDraftInput,
  ): Promise<BookDetail> {
    const current = await this.bookRepository.findDraftState(bookId, accountId);
    if (
      current?.status !== 'DRAFT' ||
      current.revision !== input.expectedRevision
    ) {
      assertApplied(classifyBookMutationMiss(current, 'DRAFT'));
    }
    const content = normalizeBookContent(input.content);
    const snapshot = await this.storeRevision(
      bookId,
      input.expectedRevision + 1,
      input.title,
      content,
    );
    const result = await this.persistOrDiscard(snapshot.contentKey, () =>
      this.bookRepository.updateDraft({
        bookId,
        accountId,
        expectedRevision: input.expectedRevision,
        ...snapshot,
      }),
    );
    await this.discardContent(result.replacedContentKey);
    return toBookDetail(result.book, accountId, content);
  }

  async signDraft(
    accountId: string,
    bookId: string,
    input: SignBookInput,
  ): Promise<BookDetail> {
    const result = assertApplied(
      await this.bookRepository.signDraft({
        bookId,
        accountId,
        characterId: input.characterId,
      }),
    );
    return this.withContent(result.book, accountId);
  }

  async publishBook(accountId: string, bookId: string): Promise<BookDetail> {
    const result = assertApplied(
      await this.bookRepository.publishSigned({ bookId, accountId }),
    );
    return this.withContent(result.book, accountId);
  }

  async discardDraft(accountId: string, bookId: string): Promise<void> {
    const result = assertApplied(
      await this.bookRepository.deleteDraft({ bookId, accountId }),
    );
    await this.discardContent(result.replacedContentKey);
  }

  async reportBook(
    accountId: string,
    bookId: string,
    input: ReportBookInput,
    actorRole: AccountRole = 'PLAYER',
    traceId: string | null = null,
  ): Promise<{ readonly message: string }> {
    const repo = this.moderationRepository;
    if (!repo) {
      throw new InternalServerErrorException('Moderação indisponível.');
    }
    const result = await repo.incrementReportCount(bookId);
    if (result.status !== 'applied') {
      throw new NotFoundException(BOOK_NOT_FOUND_MESSAGE);
    }
    await this.auditTrail?.record({
      actorAccountId: accountId,
      actorRole,
      action: 'book.reported',
      resource: `book:${bookId}`,
      outcome: 'SUCCESS',
      traceId,
      metadata: { reasonLength: input.reason.length },
    });
    return {
      message: 'Denúncia registrada para análise da moderação.',
    };
  }

  private async storeRevision(
    bookId: string,
    revision: number,
    rawTitle: string,
    content: string,
  ): Promise<BookContentSnapshot> {
    const contentKey = buildBookContentStorageKey(
      bookId,
      revision,
      randomUUID(),
    );
    const stored = await this.contentStorage.writeContent(contentKey, content);
    return {
      title: sanitizeBookTitle(rawTitle),
      contentKey,
      contentSha256: stored.sha256,
      contentLength: stored.contentLength,
      wordCount: countBookWords(content),
      excerpt: buildBookExcerpt(content),
    };
  }

  private async persistOrDiscard(
    contentKey: string,
    persist: () => Promise<BookMutationResult>,
  ): Promise<AppliedMutation> {
    try {
      return assertApplied(await persist());
    } catch (error) {
      await this.discardContent(contentKey);
      throw error;
    }
  }

  private async discardContent(contentKey: string | undefined): Promise<void> {
    if (!contentKey) {
      return;
    }
    try {
      await this.contentStorage.removeContent(contentKey);
    } catch (error) {
      this.logger.warn(
        {
          message: 'Falha ao remover conteúdo órfão de livro.',
          contentKey,
          reason: formatUnknownError(error),
        },
        LOG_CONTEXT,
      );
    }
  }

  private async withContent(
    record: PersistedBook,
    accountId: string,
  ): Promise<BookDetail> {
    const loaded = await this.contentStorage.readContent(record.contentKey);
    if (loaded?.sha256 !== record.contentSha256) {
      throw new InternalServerErrorException(
        'Conteúdo do livro indisponível ou corrompido no armazenamento.',
      );
    }
    return toBookDetail(record, accountId, loaded.content);
  }

  private toListResponse(
    page: BookPage,
    accountId: string,
    query: ListBooksQuery,
  ): BookListResponse {
    return BookListResponseSchema.parse({
      items: page.items.map((item) => toBookSummary(item, accountId)),
      total: page.total,
      limit: query.limit,
      offset: query.offset,
    });
  }
}
