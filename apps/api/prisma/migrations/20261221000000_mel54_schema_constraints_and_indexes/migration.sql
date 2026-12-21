-- MEL-54: constraints CHECK/UNIQUE em InventoryItem e alinhamento de índices (OutboxEvent / DevkitKnowledgeChunk).
-- Nota: o DSL do Prisma não declara CHECK constraints; elas vivem nesta migration e são validadas em Postgres real.

-- CreateIndex (permite múltiplos NULL em equippedSlot, bloqueia dois itens no mesmo slot equipado)
CREATE UNIQUE INDEX "InventoryItem_characterId_equippedSlot_key"
  ON "InventoryItem"("characterId", "equippedSlot");

-- CreateIndex (cobre predicado de claimPendingBatch em OutboxEventRepository)
CREATE INDEX "OutboxEvent_status_nextRetryAt_processedAt_createdAt_idx"
  ON "OutboxEvent"("status", "nextRetryAt", "processedAt", "createdAt");

-- DropIndex (prefixo esquerdo já coberto por DevkitKnowledgeChunk_sourcePath_chunkIndex_key)
DROP INDEX "DevkitKnowledgeChunk_sourcePath_idx";

-- AddCheckConstraints (espelha packages/shared/src/domain/item-rarity.ts e schemas/inventory.schemas.ts)
ALTER TABLE "InventoryItem"
  ADD CONSTRAINT "InventoryItem_quantity_positive_chk" CHECK ("quantity" > 0),
  ADD CONSTRAINT "InventoryItem_quality_range_chk" CHECK ("quality" >= 1 AND "quality" <= 100),
  ADD CONSTRAINT "InventoryItem_durability_nonnegative_chk" CHECK ("durability" IS NULL OR "durability" >= 0),
  ADD CONSTRAINT "InventoryItem_slotIndex_nonnegative_chk" CHECK ("slotIndex" IS NULL OR "slotIndex" >= 0);
