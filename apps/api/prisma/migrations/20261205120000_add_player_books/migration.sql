-- CreateEnum
CREATE TYPE "BookStatus" AS ENUM ('DRAFT', 'SIGNED', 'PUBLISHED');

-- CreateTable
CREATE TABLE "Book" (
    "id" UUID NOT NULL,
    "authorAccountId" UUID NOT NULL,
    "authorCharacterId" UUID,
    "authorCharacterName" VARCHAR(24),
    "title" VARCHAR(80) NOT NULL,
    "status" "BookStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "contentKey" VARCHAR(256) NOT NULL,
    "contentSha256" CHAR(64) NOT NULL,
    "contentLength" INTEGER NOT NULL,
    "wordCount" INTEGER NOT NULL,
    "excerpt" VARCHAR(180) NOT NULL,
    "signedAt" TIMESTAMPTZ(6),
    "publishedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Book_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Book_authorAccountId_updatedAt_id_idx" ON "Book"("authorAccountId", "updatedAt" DESC, "id");

-- CreateIndex
CREATE INDEX "Book_status_publishedAt_id_idx" ON "Book"("status", "publishedAt" DESC, "id");

-- AddForeignKey
ALTER TABLE "Book" ADD CONSTRAINT "Book_authorAccountId_fkey" FOREIGN KEY ("authorAccountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Book" ADD CONSTRAINT "Book_authorCharacterId_fkey" FOREIGN KEY ("authorCharacterId") REFERENCES "Character"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Book lifecycle integrity checks
ALTER TABLE "Book"
  ADD CONSTRAINT "Book_revision_positive_chk" CHECK ("revision" >= 1),
  ADD CONSTRAINT "Book_counts_nonnegative_chk" CHECK ("contentLength" >= 0 AND "wordCount" >= 0),
  ADD CONSTRAINT "Book_signature_required_chk" CHECK (
    "status" = 'DRAFT' OR ("authorCharacterName" IS NOT NULL AND "signedAt" IS NOT NULL)
  ),
  ADD CONSTRAINT "Book_published_at_required_chk" CHECK (
    "status" <> 'PUBLISHED' OR "publishedAt" IS NOT NULL
  );
