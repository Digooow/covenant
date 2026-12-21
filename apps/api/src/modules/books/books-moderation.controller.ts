import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type BookDetail,
  BookIdParamSchema,
  type BookListResponse,
  type ListBooksQuery,
  ListBooksQuerySchema,
  type ModerateBookInput,
  ModerateBookSchema,
} from '@covenant/shared';
import {
  type AuthenticatedAccount,
  CurrentAccount,
} from '../../common/decorators/current-account.decorator';
import { Roles, Scopes } from '../../common/decorators/rbac.decorator';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BooksModerationService } from './books-moderation.service';

const BOOK_ID_PIPE = new ZodValidationPipe(BookIdParamSchema);
const LIST_QUERY_PIPE = new ZodValidationPipe(ListBooksQuerySchema);

@Roles('MODERATOR', 'ADMIN')
@Scopes('ops:audit')
@Controller('books/moderation')
export class BooksModerationController {
  constructor(private readonly moderationService: BooksModerationService) {}

  @Get('queue')
  listQueue(
    @CurrentAccount() account: AuthenticatedAccount,
    @Query(LIST_QUERY_PIPE) query: ListBooksQuery,
  ): Promise<BookListResponse> {
    return this.moderationService.listQueue(account.accountId, query);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post(':id')
  @HttpCode(HttpStatus.OK)
  moderateBook(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', BOOK_ID_PIPE) id: string,
    @Body(new ZodValidationPipe(ModerateBookSchema)) body: ModerateBookInput,
    @Req() req: RequestWithTrace,
  ): Promise<BookDetail> {
    return this.moderationService.moderateBook({
      moderatorAccountId: account.accountId,
      moderatorRole: account.role,
      bookId: id,
      input: body,
      traceId: req.traceId ?? null,
    });
  }
}
