import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type BookDetail,
  BookIdParamSchema,
  type BookListResponse,
  type CreateBookDraftInput,
  CreateBookDraftSchema,
  type GenericMessageResponse,
  GenericMessageResponseSchema,
  type ListBooksQuery,
  ListBooksQuerySchema,
  type ReportBookInput,
  ReportBookSchema,
  type SignBookInput,
  SignBookSchema,
  type UpdateBookDraftInput,
  UpdateBookDraftSchema,
} from '@covenant/shared';
import {
  type AuthenticatedAccount,
  CurrentAccount,
} from '../../common/decorators/current-account.decorator';
import { Roles, Scopes } from '../../common/decorators/rbac.decorator';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BooksService } from './books.service';

const BOOK_ID_PIPE = new ZodValidationPipe(BookIdParamSchema);
const LIST_QUERY_PIPE = new ZodValidationPipe(ListBooksQuerySchema);
const WRITE_THROTTLE = { default: { limit: 30, ttl: 60_000 } };

@Roles('PLAYER', 'MODERATOR', 'ADMIN')
@Controller('books')
export class BooksController {
  constructor(private readonly booksService: BooksService) {}

  @Scopes('character:read')
  @Get()
  listLibrary(
    @CurrentAccount() account: AuthenticatedAccount,
    @Query(LIST_QUERY_PIPE) query: ListBooksQuery,
  ): Promise<BookListResponse> {
    return this.booksService.listLibrary(account.accountId, query);
  }

  @Scopes('character:read')
  @Get('mine')
  listAuthored(
    @CurrentAccount() account: AuthenticatedAccount,
    @Query(LIST_QUERY_PIPE) query: ListBooksQuery,
  ): Promise<BookListResponse> {
    return this.booksService.listAuthored(account.accountId, query);
  }

  @Scopes('character:read')
  @Get(':id')
  getBook(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', BOOK_ID_PIPE) id: string,
  ): Promise<BookDetail> {
    return this.booksService.getBook(account.accountId, id, account.role);
  }

  @Scopes('character:read')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post(':id/report')
  @HttpCode(HttpStatus.OK)
  async reportBook(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', BOOK_ID_PIPE) id: string,
    @Body(new ZodValidationPipe(ReportBookSchema)) body: ReportBookInput,
    @Req() req: RequestWithTrace,
  ): Promise<GenericMessageResponse> {
    const result = await this.booksService.reportBook(
      account.accountId,
      id,
      body,
      account.role,
      req.traceId ?? null,
    );
    return GenericMessageResponseSchema.parse(result);
  }

  @Scopes('character:write')
  @Throttle(WRITE_THROTTLE)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  createDraft(
    @CurrentAccount() account: AuthenticatedAccount,
    @Body(new ZodValidationPipe(CreateBookDraftSchema))
    body: CreateBookDraftInput,
  ): Promise<BookDetail> {
    return this.booksService.createDraft(account.accountId, body);
  }

  @Scopes('character:write')
  @Throttle(WRITE_THROTTLE)
  @Put(':id')
  updateDraft(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', BOOK_ID_PIPE) id: string,
    @Body(new ZodValidationPipe(UpdateBookDraftSchema))
    body: UpdateBookDraftInput,
  ): Promise<BookDetail> {
    return this.booksService.updateDraft(account.accountId, id, body);
  }

  @Scopes('character:write')
  @Throttle(WRITE_THROTTLE)
  @Post(':id/sign')
  @HttpCode(HttpStatus.OK)
  signDraft(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', BOOK_ID_PIPE) id: string,
    @Body(new ZodValidationPipe(SignBookSchema)) body: SignBookInput,
  ): Promise<BookDetail> {
    return this.booksService.signDraft(account.accountId, id, body);
  }

  @Scopes('character:write')
  @Throttle(WRITE_THROTTLE)
  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  publishBook(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', BOOK_ID_PIPE) id: string,
  ): Promise<BookDetail> {
    return this.booksService.publishBook(account.accountId, id);
  }

  @Scopes('character:write')
  @Throttle(WRITE_THROTTLE)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  discardDraft(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', BOOK_ID_PIPE) id: string,
  ): Promise<void> {
    return this.booksService.discardDraft(account.accountId, id);
  }
}
