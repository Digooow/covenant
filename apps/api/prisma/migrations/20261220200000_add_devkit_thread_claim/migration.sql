-- AlterTable
ALTER TABLE "DevkitAgentThread"
  ADD COLUMN "claimToken" UUID,
  ADD COLUMN "claimExpiresAt" TIMESTAMPTZ(6);
