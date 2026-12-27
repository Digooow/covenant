-- Objetos fixos do mundo: uma linha por objeto que mudou (árvore cortada e quando volta).
CREATE TABLE "WorldObjectChange" (
    "mapId" VARCHAR(16) NOT NULL,
    "objectId" VARCHAR(24) NOT NULL,
    "regionId" VARCHAR(32) NOT NULL,
    "cutAt" TIMESTAMPTZ(3) NOT NULL,
    "regrowAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WorldObjectChange_pkey" PRIMARY KEY ("mapId","objectId")
);

CREATE INDEX "WorldObjectChange_mapId_regionId_objectId_idx" ON "WorldObjectChange"("mapId", "regionId", "objectId");
