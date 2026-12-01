-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "AccountRole" AS ENUM ('PLAYER', 'MODERATOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "CharacterPresenceMode" AS ENUM ('ONLINE', 'OFFLINE_ROUTINE', 'OFFLINE_SHOP', 'OFFLINE_GUARD');

-- CreateEnum
CREATE TYPE "DevkitThreadStatus" AS ENUM ('IDLE', 'AWAITING_APPROVAL', 'COMPLETED', 'REJECTED', 'FAILED');

-- CreateTable
CREATE TABLE "Account" (
    "id" UUID NOT NULL,
    "username" VARCHAR(32) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "passwordHash" TEXT,
    "emailVerifiedAt" TIMESTAMPTZ(6),
    "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
    "totpSecretEncrypted" TEXT,
    "role" "AccountRole" NOT NULL DEFAULT 'PLAYER',
    "avatarConfig" JSONB NOT NULL DEFAULT '{}',
    "lastMapId" VARCHAR(64) NOT NULL DEFAULT 'covenant-haven',
    "lastX" INTEGER NOT NULL DEFAULT 400,
    "lastY" INTEGER NOT NULL DEFAULT 320,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "familyId" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "revokedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MfaBackupCode" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "codeHash" VARCHAR(64) NOT NULL,
    "usedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MfaBackupCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountOAuthAccount" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "providerAccountId" VARCHAR(191) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountOAuthAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountPasskey" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "credentialId" VARCHAR(255) NOT NULL,
    "publicKey" TEXT NOT NULL,
    "counter" INTEGER NOT NULL DEFAULT 0,
    "deviceType" VARCHAR(32) NOT NULL,
    "backedUp" BOOLEAN NOT NULL DEFAULT false,
    "transports" VARCHAR(32)[],
    "label" VARCHAR(80) NOT NULL DEFAULT 'Dispositivo',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMPTZ(6),

    CONSTRAINT "AccountPasskey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "aggregateType" VARCHAR(48) NOT NULL,
    "aggregateId" VARCHAR(64) NOT NULL,
    "eventType" VARCHAR(80) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(6),

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actorAccountId" UUID,
    "actorRole" VARCHAR(24) NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "resource" VARCHAR(120) NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "ipHash" VARCHAR(64),
    "traceId" VARCHAR(64),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Character" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "name" VARCHAR(24) NOT NULL,
    "normalizedName" VARCHAR(24) NOT NULL,
    "originKey" VARCHAR(32) NOT NULL,
    "appearance" JSONB NOT NULL,
    "level" SMALLINT NOT NULL DEFAULT 1,
    "totalSkillMilestones" BIGINT NOT NULL DEFAULT 0,
    "availableAttributePoints" SMALLINT NOT NULL DEFAULT 0,
    "hpCurrent" SMALLINT NOT NULL,
    "staminaCurrent" SMALLINT NOT NULL,
    "manaCurrent" SMALLINT NOT NULL,
    "hungerCurrent" SMALLINT NOT NULL DEFAULT 100,
    "thirstCurrent" SMALLINT NOT NULL DEFAULT 100,
    "fatigueCurrent" SMALLINT NOT NULL DEFAULT 0,
    "hexQ" INTEGER NOT NULL DEFAULT 0,
    "hexR" INTEGER NOT NULL DEFAULT 0,
    "hexZ" INTEGER NOT NULL DEFAULT 0,
    "presenceMode" "CharacterPresenceMode" NOT NULL DEFAULT 'ONLINE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Character_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CharacterAttribute" (
    "characterId" UUID NOT NULL,
    "physique" SMALLINT NOT NULL DEFAULT 5,
    "dexterity" SMALLINT NOT NULL DEFAULT 5,
    "stamina" SMALLINT NOT NULL DEFAULT 5,
    "magic" SMALLINT NOT NULL DEFAULT 5,
    "perception" SMALLINT NOT NULL DEFAULT 5,
    "willpower" SMALLINT NOT NULL DEFAULT 5,
    "handling" SMALLINT NOT NULL DEFAULT 5,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "CharacterAttribute_pkey" PRIMARY KEY ("characterId")
);

-- CreateTable
CREATE TABLE "DevkitAgentThread" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "status" "DevkitThreadStatus" NOT NULL DEFAULT 'IDLE',
    "provider" VARCHAR(32) NOT NULL DEFAULT 'deterministic-fallback',
    "modelName" VARCHAR(80) NOT NULL DEFAULT 'gemini-2.5-flash',
    "promptVersion" VARCHAR(40) NOT NULL DEFAULT 'devkit-graph-v1',
    "lastNode" VARCHAR(64),
    "totalTokensUsed" INTEGER NOT NULL DEFAULT 0,
    "pendingApproval" JSONB,
    "messages" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "DevkitAgentThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevkitKnowledgeChunk" (
    "id" UUID NOT NULL,
    "sourcePath" VARCHAR(200) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "section" VARCHAR(160) NOT NULL,
    "chunkIndex" SMALLINT NOT NULL,
    "content" TEXT NOT NULL,
    "contentHash" CHAR(64) NOT NULL,
    "embeddingModel" VARCHAR(64) NOT NULL,
    "embedding" DOUBLE PRECISION[],
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "DevkitKnowledgeChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_username_key" ON "Account"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Account_email_key" ON "Account"("email");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_accountId_revokedAt_expiresAt_idx" ON "RefreshToken"("accountId", "revokedAt", "expiresAt");

-- CreateIndex
CREATE INDEX "MfaBackupCode_accountId_usedAt_idx" ON "MfaBackupCode"("accountId", "usedAt");

-- CreateIndex
CREATE INDEX "AccountOAuthAccount_accountId_idx" ON "AccountOAuthAccount"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountOAuthAccount_provider_providerAccountId_key" ON "AccountOAuthAccount"("provider", "providerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountPasskey_credentialId_key" ON "AccountPasskey"("credentialId");

-- CreateIndex
CREATE INDEX "AccountPasskey_accountId_idx" ON "AccountPasskey"("accountId");

-- CreateIndex
CREATE INDEX "AuditLog_actorAccountId_createdAt_idx" ON "AuditLog"("actorAccountId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "idx_outbox_pending" ON "OutboxEvent" ("createdAt" ASC) WHERE "status" = 'PENDING';

-- CreateIndex
CREATE UNIQUE INDEX "Character_normalizedName_key" ON "Character"("normalizedName");

-- CreateIndex
CREATE INDEX "Character_accountId_createdAt_id_idx" ON "Character"("accountId", "createdAt" DESC, "id");

-- CreateIndex
CREATE INDEX "DevkitAgentThread_accountId_updatedAt_id_idx" ON "DevkitAgentThread"("accountId", "updatedAt" DESC, "id");

-- CreateIndex
CREATE INDEX "DevkitKnowledgeChunk_sourcePath_idx" ON "DevkitKnowledgeChunk"("sourcePath");

-- CreateIndex
CREATE UNIQUE INDEX "DevkitKnowledgeChunk_sourcePath_chunkIndex_key" ON "DevkitKnowledgeChunk"("sourcePath", "chunkIndex");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MfaBackupCode" ADD CONSTRAINT "MfaBackupCode_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountOAuthAccount" ADD CONSTRAINT "AccountOAuthAccount_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountPasskey" ADD CONSTRAINT "AccountPasskey_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Character" ADD CONSTRAINT "Character_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharacterAttribute" ADD CONSTRAINT "CharacterAttribute_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevkitAgentThread" ADD CONSTRAINT "DevkitAgentThread_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AuditLog append-only defense-in-depth trigger (PostgreSQL)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only; % is not permitted', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_log_no_update
  BEFORE UPDATE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

CREATE TRIGGER trg_audit_log_no_delete
  BEFORE DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- Character domain integrity checks
ALTER TABLE "Character"
  ADD CONSTRAINT "Character_level_positive" CHECK ("level" >= 1),
  ADD CONSTRAINT "Character_attr_points_nonneg" CHECK ("availableAttributePoints" >= 0),
  ADD CONSTRAINT "Character_vitals_nonneg" CHECK (
    "hpCurrent" >= 0 AND "staminaCurrent" >= 0 AND "manaCurrent" >= 0
    AND "hungerCurrent" BETWEEN 0 AND 100
    AND "thirstCurrent" BETWEEN 0 AND 100
    AND "fatigueCurrent" BETWEEN 0 AND 100
  );

ALTER TABLE "CharacterAttribute"
  ADD CONSTRAINT "CharacterAttribute_bounds" CHECK (
    "physique" >= 1 AND "dexterity" >= 1 AND "stamina" >= 1
    AND "magic" >= 1 AND "perception" >= 1 AND "willpower" >= 1 AND "handling" >= 1
  );

-- Hybrid RAG full-text GIN index
CREATE INDEX "DevkitKnowledgeChunk_fts_idx"
  ON "DevkitKnowledgeChunk"
  USING GIN (to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("section", '') || ' ' || "content"));

-- Resilient pgvector activation (falls back to JSONB/Float[] if extension is unavailable on host)
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS vector;
  ALTER TABLE "DevkitKnowledgeChunk" ADD COLUMN IF NOT EXISTS "embeddingVec" vector(768);
  CREATE INDEX IF NOT EXISTS "DevkitKnowledgeChunk_vec_hnsw_idx"
    ON "DevkitKnowledgeChunk" USING hnsw ("embeddingVec" vector_cosine_ops);
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END $$;
