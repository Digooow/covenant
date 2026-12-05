import { Module } from '@nestjs/common';
import {
  BOOK_CONTENT_STORAGE_PORT,
  S3BookContentStorage,
} from './book-content.storage';
import { BookRepository } from './book.repository';
import { BooksController } from './books.controller';
import { BooksService } from './books.service';

@Module({
  controllers: [BooksController],
  providers: [
    BookRepository,
    S3BookContentStorage,
    { provide: BOOK_CONTENT_STORAGE_PORT, useExisting: S3BookContentStorage },
    BooksService,
  ],
})
export class BooksModule {}
