import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  type BookDetail,
  BookDetailSchema,
  type BookListResponse,
  BookListResponseSchema,
  type CreateBookDraftInput,
  type GenericMessageResponse,
  GenericMessageResponseSchema,
  type ModerateBookInput,
  type ReportBookInput,
  type SignBookInput,
  type UpdateBookDraftInput,
} from '@covenant/shared';
import { map, type Observable } from 'rxjs';

const BOOKS_ENDPOINT = '/api/v1/books';

export type BookShelfScope = 'library' | 'mine';

function bookUrl(bookId: string, action = ''): string {
  return `${BOOKS_ENDPOINT}/${encodeURIComponent(bookId)}${action}`;
}

function parseDetail(raw: unknown): BookDetail {
  return BookDetailSchema.parse(raw);
}

@Injectable({ providedIn: 'root' })
export class BookApiClient {
  private readonly http = inject(HttpClient);

  listBooks(scope: BookShelfScope, limit: number, offset: number): Observable<BookListResponse> {
    const url = scope === 'mine' ? `${BOOKS_ENDPOINT}/mine` : BOOKS_ENDPOINT;
    return this.http
      .get<unknown>(url, { params: { limit: String(limit), offset: String(offset) } })
      .pipe(map((raw) => BookListResponseSchema.parse(raw)));
  }

  getBook(bookId: string): Observable<BookDetail> {
    return this.http.get<unknown>(bookUrl(bookId)).pipe(map(parseDetail));
  }

  createDraft(input: CreateBookDraftInput): Observable<BookDetail> {
    return this.http.post<unknown>(BOOKS_ENDPOINT, input).pipe(map(parseDetail));
  }

  updateDraft(bookId: string, input: UpdateBookDraftInput): Observable<BookDetail> {
    return this.http.put<unknown>(bookUrl(bookId), input).pipe(map(parseDetail));
  }

  signDraft(bookId: string, input: SignBookInput): Observable<BookDetail> {
    return this.http.post<unknown>(bookUrl(bookId, '/sign'), input).pipe(map(parseDetail));
  }

  publishBook(bookId: string): Observable<BookDetail> {
    return this.http.post<unknown>(bookUrl(bookId, '/publish'), {}).pipe(map(parseDetail));
  }

  discardDraft(bookId: string): Observable<void> {
    return this.http.delete<void>(bookUrl(bookId));
  }

  reportBook(bookId: string, input: ReportBookInput): Observable<GenericMessageResponse> {
    return this.http
      .post<unknown>(bookUrl(bookId, '/report'), input)
      .pipe(map((raw) => GenericMessageResponseSchema.parse(raw)));
  }

  listModerationQueue(limit: number, offset: number): Observable<BookListResponse> {
    return this.http
      .get<unknown>(`${BOOKS_ENDPOINT}/moderation/queue`, {
        params: { limit: String(limit), offset: String(offset) },
      })
      .pipe(map((raw) => BookListResponseSchema.parse(raw)));
  }

  moderateBook(bookId: string, input: ModerateBookInput): Observable<BookDetail> {
    return this.http
      .post<unknown>(`${BOOKS_ENDPOINT}/moderation/${encodeURIComponent(bookId)}`, input)
      .pipe(map(parseDetail));
  }
}
