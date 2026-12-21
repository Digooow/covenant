-- Livros pertencem ao servidor após publicação (anonimizados se a conta for excluída)
-- e passam por fila de moderação com suporte a denúncias.

CREATE TYPE "BookModerationStatus" AS ENUM (
  'NOT_SUBMITTED',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'ARCHIVED'
);

ALTER TABLE "Book" DROP CONSTRAINT "Book_authorAccountId_fkey";
ALTER TABLE "Book" ALTER COLUMN "authorAccountId" DROP NOT NULL;
ALTER TABLE "Book"
  ADD CONSTRAINT "Book_authorAccountId_fkey"
  FOREIGN KEY ("authorAccountId") REFERENCES "Account"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Book"
  ADD COLUMN "moderationStatus" "BookModerationStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
  ADD COLUMN "moderationNote" VARCHAR(400),
  ADD COLUMN "moderatedAt" TIMESTAMPTZ(6),
  ADD COLUMN "moderatedByAccountId" UUID,
  ADD COLUMN "reportCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Book"
  ADD CONSTRAINT "Book_reportCount_nonnegative_chk" CHECK ("reportCount" >= 0);

UPDATE "Book"
  SET "moderationStatus" = 'APPROVED'
  WHERE "status" = 'PUBLISHED';

DROP INDEX IF EXISTS "Book_status_publishedAt_id_idx";
CREATE INDEX "Book_status_moderationStatus_publishedAt_id_idx"
  ON "Book"("status", "moderationStatus", "publishedAt" DESC, "id");
