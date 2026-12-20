-- MEL-46: inventário real e skills salvas no servidor (docs/design-de-jogo/itens-e-inventario.md).
-- O kit inicial é dado na primeira leitura do inventário (starterKitGrantedAt marca que já foi dado).

-- CreateEnum
CREATE TYPE "InventoryContainer" AS ENUM ('BACKPACK', 'PLAZA_CHEST');

-- AlterTable
ALTER TABLE "Character" ADD COLUMN     "inventoryVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "starterKitGrantedAt" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "CharacterSkill" (
    "characterId" UUID NOT NULL,
    "skillId" VARCHAR(48) NOT NULL,
    "rank" SMALLINT NOT NULL DEFAULT 0,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "CharacterSkill_pkey" PRIMARY KEY ("characterId","skillId")
);

-- CreateTable
CREATE TABLE "InventoryItem" (
    "id" UUID NOT NULL,
    "characterId" UUID NOT NULL,
    "container" "InventoryContainer" NOT NULL DEFAULT 'BACKPACK',
    "itemKey" VARCHAR(48) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "quality" SMALLINT NOT NULL,
    "durability" SMALLINT,
    "slotIndex" SMALLINT,
    "equippedSlot" VARCHAR(16),
    "creatorCharacterId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InventoryItem_characterId_container_slotIndex_key" ON "InventoryItem"("characterId", "container", "slotIndex");

-- AddForeignKey
ALTER TABLE "CharacterSkill" ADD CONSTRAINT "CharacterSkill_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

