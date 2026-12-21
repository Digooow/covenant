import { Module } from '@nestjs/common';
import {
  BOOK_CONTENT_STORAGE_PORT,
  S3BookContentStorage,
} from './book-content.storage';
import { BookModerationRepository } from './book-moderation.repository';
import { BookRepository } from './book.repository';
import { BooksModerationController } from './books-moderation.controller';
import { BooksModerationService } from './books-moderation.service';
import { BooksController } from './books.controller';
import { BooksService } from './books.service';

@Module({
  // Moderation controller MUST come before BooksController so /moderation/* is not matched as :id.
  controllers: [BooksModerationController, BooksController],
  providers: [
    BookRepository,
    BookModerationRepository,
    S3BookContentStorage,
    { provide: BOOK_CONTENT_STORAGE_PORT, useExisting: S3BookContentStorage },
    BooksService,
    BooksModerationService,
  ],
})
export class BooksModule {}
