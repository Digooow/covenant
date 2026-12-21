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
  type ListBooksQuery,
  type ModerateBookInput,
} from '@covenant/shared';
import { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import {
  BOOK_CONTENT_STORAGE_PORT,
  type BookContentStoragePort,
} from './book-content.storage';
import { BookModerationRepository } from './book-moderation.repository';
import { toBookDetail, toBookSummary } from './book.mapper';

@Injectable()
export class BooksModerationService {
  constructor(
    private readonly moderationRepository: BookModerationRepository,
    @Inject(BOOK_CONTENT_STORAGE_PORT)
    private readonly contentStorage: BookContentStoragePort,
    @Optional() private readonly auditTrail?: AuditTrailService,
  ) {}

  async listQueue(
    viewerAccountId: string,
    query: ListBooksQuery,
  ): Promise<BookListResponse> {
    const page = await this.moderationRepository.findModerationQueuePage(query);
    return BookListResponseSchema.parse({
      items: page.items.map((item) => toBookSummary(item, viewerAccountId)),
      total: page.total,
      limit: query.limit,
      offset: query.offset,
    });
  }

  async moderateBook(params: {
    readonly moderatorAccountId: string;
    readonly moderatorRole: AccountRole;
    readonly bookId: string;
    readonly input: ModerateBookInput;
    readonly traceId: string | null;
  }): Promise<BookDetail> {
    const result = await this.moderationRepository.applyDecision({
      bookId: params.bookId,
      moderatorAccountId: params.moderatorAccountId,
      action: params.input.action,
      note: params.input.note,
    });
    if (result.status === 'not_found') {
      throw new NotFoundException('Livro não encontrado.');
    }
    if (result.status !== 'applied') {
      throw new ConflictException(
        'Este livro não está elegível para essa ação de moderação.',
      );
    }

    await this.auditTrail?.record({
      actorAccountId: params.moderatorAccountId,
      actorRole: params.moderatorRole,
      action: `book.moderation.${params.input.action}`,
      resource: `book:${params.bookId}`,
      outcome: 'SUCCESS',
      traceId: params.traceId,
    });

    const loaded = await this.contentStorage.readContent(
      result.book.contentKey,
    );
    if (loaded?.sha256 !== result.book.contentSha256) {
      throw new InternalServerErrorException(
        'Conteúdo do livro indisponível ou corrompido no armazenamento.',
      );
    }
    return toBookDetail(result.book, params.moderatorAccountId, loaded.content);
  }
}
