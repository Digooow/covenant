-- MEL-67: remove legacy 2D columns superseded by Character and CharacterState/WorldSync.
ALTER TABLE "Account"
  DROP COLUMN IF EXISTS "avatarConfig",
  DROP COLUMN IF EXISTS "lastMapId",
  DROP COLUMN IF EXISTS "lastX",
  DROP COLUMN IF EXISTS "lastY";
