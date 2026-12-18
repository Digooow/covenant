-- Um vínculo por provedor em cada conta. Antes, dois vínculos Google feitos ao
-- mesmo tempo podiam deixar a conta com dois "sub" diferentes.
-- Se já existir conta com vínculo duplicado, a migração para aqui sem apagar
-- nada; o responsável decide qual vínculo manter e roda de novo.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "AccountOAuthAccount"
    GROUP BY "accountId", "provider"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'AccountOAuthAccount tem contas com mais de um vínculo do mesmo provedor. Resolva os duplicados antes de aplicar 20261217000000_oauth_unique_and_purge_indexes.';
  END IF;
END $$;

-- CreateIndex
CREATE UNIQUE INDEX "AccountOAuthAccount_accountId_provider_key" ON "AccountOAuthAccount"("accountId", "provider");

-- DropIndex (o índice único acima já começa por accountId)
DROP INDEX "AccountOAuthAccount_accountId_idx";

-- CreateIndex (expurgo diário de refresh tokens vencidos ou revogados)
CREATE INDEX "RefreshToken_expiresAt_idx" ON "RefreshToken"("expiresAt");

-- CreateIndex
CREATE INDEX "RefreshToken_revokedAt_idx" ON "RefreshToken"("revokedAt");

-- CreateIndex (expurgo de eventos PUBLISHED e filtro por status no admin)
CREATE INDEX "OutboxEvent_status_createdAt_idx" ON "OutboxEvent"("status", "createdAt");

-- CreateIndex (ON DELETE SET NULL ao apagar personagem varre Book por autor)
CREATE INDEX "Book_authorCharacterId_idx" ON "Book"("authorCharacterId");
