import * as z from 'zod';
import { screenTextForSafety } from '../domain/book-moderation';
import {
  BOOK_CONTENT_MIN_LENGTH,
  BOOK_LIST_DEFAULT_LIMIT,
  BOOK_LIST_MAX_LIMIT,
  BOOK_MODERATION_ACTIONS,
  BOOK_MODERATION_NOTE_MAX_LENGTH,
  BOOK_MODERATION_STATUSES,
  BOOK_REPORT_REASON_MAX_LENGTH,
  BOOK_REPORT_REASON_MIN_LENGTH,
  BOOK_STATUSES,
  BOOK_TITLE_MAX_LENGTH,
  BOOK_TITLE_MIN_LENGTH,
} from '../domain/book-rules';

export const BookIdParamSchema = z.uuid('Identificador de livro inválido.');
export const BookStatusSchema = z.enum(BOOK_STATUSES);
export const BookModerationStatusSchema = z.enum(BOOK_MODERATION_STATUSES);
export const BookModerationActionSchema = z.enum(BOOK_MODERATION_ACTIONS);

function refineSafeText(value: string, ctx: z.RefinementCtx): void {
  const result = screenTextForSafety(value);
  if (!result.ok) {
    ctx.addIssue({ code: 'custom', message: result.message });
  }
}

export const BookTitleSchema = z
  .string()
  .trim()
  .min(BOOK_TITLE_MIN_LENGTH, `O título precisa de ao menos ${BOOK_TITLE_MIN_LENGTH} caracteres.`)
  .max(BOOK_TITLE_MAX_LENGTH, `O título aceita no máximo ${BOOK_TITLE_MAX_LENGTH} caracteres.`)
  .superRefine(refineSafeText);

export const BookContentSchema = z
  .string()
  .trim()
  .min(BOOK_CONTENT_MIN_LENGTH, `Escreva ao menos ${BOOK_CONTENT_MIN_LENGTH} caracteres.`)
  .superRefine(refineSafeText);

export const CreateBookDraftSchema = z
  .object({
    title: BookTitleSchema,
    content: BookContentSchema,
  })
  .strict();
export type CreateBookDraftInput = z.infer<typeof CreateBookDraftSchema>;

export const UpdateBookDraftSchema = z
  .object({
    title: BookTitleSchema,
    content: BookContentSchema,
    expectedRevision: z.number().int().min(1),
  })
  .strict();
export type UpdateBookDraftInput = z.infer<typeof UpdateBookDraftSchema>;

export const SignBookSchema = z
  .object({
    characterId: z.uuid('Escolha um personagem válido para assinar o livro.'),
  })
  .strict();
export type SignBookInput = z.infer<typeof SignBookSchema>;

export const ModerateBookSchema = z
  .object({
    action: BookModerationActionSchema,
    note: z.string().trim().max(BOOK_MODERATION_NOTE_MAX_LENGTH).optional(),
  })
  .strict();
export type ModerateBookInput = z.infer<typeof ModerateBookSchema>;

export const ReportBookSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(
        BOOK_REPORT_REASON_MIN_LENGTH,
        `Descreva o motivo com ao menos ${BOOK_REPORT_REASON_MIN_LENGTH} caracteres.`,
      )
      .max(BOOK_REPORT_REASON_MAX_LENGTH),
  })
  .strict();
export type ReportBookInput = z.infer<typeof ReportBookSchema>;

export const ListBooksQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(BOOK_LIST_MAX_LIMIT).default(BOOK_LIST_DEFAULT_LIMIT),
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
  })
  .strict();
export type ListBooksQuery = z.infer<typeof ListBooksQuerySchema>;

export const BookSummarySchema = z.object({
  bookId: z.uuid(),
  title: z.string().min(1),
  status: BookStatusSchema,
  moderationStatus: BookModerationStatusSchema.default('NOT_SUBMITTED'),
  moderationNote: z.string().nullable().default(null),
  reportCount: z.number().int().nonnegative().default(0),
  excerpt: z.string(),
  wordCount: z.number().int().nonnegative(),
  revision: z.number().int().min(1),
  authorCharacterName: z.string().nullable(),
  isOwner: z.boolean(),
  signedAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type BookSummary = z.infer<typeof BookSummarySchema>;

export const BookDetailSchema = BookSummarySchema.extend({
  content: z.string(),
  contentSha256: z.string().length(64),
});
export type BookDetail = z.infer<typeof BookDetailSchema>;

export const BookListResponseSchema = z.object({
  items: z.array(BookSummarySchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().min(1).max(BOOK_LIST_MAX_LIMIT),
  offset: z.number().int().nonnegative(),
});
export type BookListResponse = z.infer<typeof BookListResponseSchema>;
