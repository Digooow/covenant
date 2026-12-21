-- MEL-53: índice GIN trigram para acelerar busca ILIKE '%q%' em Account.username (admin.repository.ts).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "Account_username_trgm_idx"
  ON "Account" USING gin ("username" gin_trgm_ops);
