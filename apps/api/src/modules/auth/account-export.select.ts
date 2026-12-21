import { CHARACTER_MAX_PER_ACCOUNT } from '@covenant/shared';
import type { Prisma } from '@prisma/client';

export const MAX_OAUTH_ACCOUNTS_FOR_EXPORT = 10;
export const MAX_PASSKEYS_FOR_EXPORT = 50;

export function buildAccountExportSelect<
  TSession extends Prisma.AccountSelect,
  TPasskey extends Prisma.AccountPasskeySelect,
>(sessionSelect: TSession, passkeySelect: TPasskey) {
  return {
    ...sessionSelect,
    oauthAccounts: {
      orderBy: { createdAt: 'asc' as const },
      take: MAX_OAUTH_ACCOUNTS_FOR_EXPORT,
      select: { provider: true, email: true, createdAt: true },
    },
    passkeys: {
      orderBy: { createdAt: 'desc' as const },
      take: MAX_PASSKEYS_FOR_EXPORT,
      select: passkeySelect,
    },
    characters: {
      orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
      take: CHARACTER_MAX_PER_ACCOUNT,
      select: {
        id: true,
        name: true,
        originKey: true,
        level: true,
        createdAt: true,
        attributes: {
          select: {
            physique: true,
            dexterity: true,
            stamina: true,
            magic: true,
            perception: true,
            willpower: true,
            handling: true,
          },
        },
        skills: { select: { skillId: true, rank: true, xp: true } },
        inventoryItems: {
          select: {
            itemKey: true,
            quantity: true,
            quality: true,
            container: true,
            slotIndex: true,
            equippedSlot: true,
          },
        },
      },
    },
  };
}
