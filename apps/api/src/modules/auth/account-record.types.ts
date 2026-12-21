import type { AuthOutboxCreateInput } from './auth-outbox-publisher.service';
import type { SessionAccountRecord } from './session.service';

export const MAX_PASSKEYS_PER_ACCOUNT = 50;
export const MAX_OAUTH_ACCOUNTS_PER_ACCOUNT = 10;

export const ACCOUNT_PROFILE_SELECT = {
  id: true,
  username: true,
  email: true,
  emailVerifiedAt: true,
  mfaEnabled: true,
  role: true,
  lastMapId: true,
  lastX: true,
  lastY: true,
  createdAt: true,
} as const;

export const ACCOUNT_SESSION_SELECT = {
  ...ACCOUNT_PROFILE_SELECT,
  passwordHash: true,
} as const;

export const ACCOUNT_AUTH_SELECT = {
  ...ACCOUNT_SESSION_SELECT,
  totpSecretEncrypted: true,
  passkeys: { select: { id: true }, take: 1 },
} as const;

export const PASSKEY_SUMMARY_SELECT = {
  id: true,
  label: true,
  deviceType: true,
  backedUp: true,
  createdAt: true,
  lastUsedAt: true,
} as const;

export interface AccountAuthRecord extends SessionAccountRecord {
  readonly totpSecretEncrypted: string | null;
  readonly passkeys: readonly { readonly id: string }[];
}

export interface PersistedPasskeySummary {
  readonly id: string;
  readonly label: string;
  readonly deviceType: string;
  readonly backedUp: boolean;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
}

export interface AccountVerificationIdentity {
  readonly id: string;
  readonly username: string;
  readonly email: string;
  readonly emailVerifiedAt: Date | null;
}

export interface AccountBasicIdentity {
  readonly id: string;
  readonly username: string;
  readonly email: string;
}

export interface PersistedSecurityOverview {
  readonly mfaEnabled: boolean;
  readonly oauthAccounts: readonly { readonly email: string }[];
  readonly passkeys: readonly PersistedPasskeySummary[];
}

export interface PersistedAccountExport extends SessionAccountRecord {
  readonly oauthAccounts: readonly {
    readonly provider: string;
    readonly email: string;
    readonly createdAt: Date;
  }[];
  readonly passkeys: readonly PersistedPasskeySummary[];
  readonly characters: readonly {
    readonly id: string;
    readonly name: string;
    readonly originKey: string;
    readonly level: number;
    readonly createdAt: Date;
    readonly attributes?: Record<string, unknown> | null;
    readonly skills?: readonly Record<string, unknown>[];
    readonly inventoryItems?: readonly Record<string, unknown>[];
  }[];
  readonly books?: readonly {
    readonly id: string;
    readonly title: string;
    readonly status: string;
    readonly createdAt: Date;
  }[];
  readonly devkitThreads?: readonly {
    readonly id: string;
    readonly title: string;
    readonly status: string;
    readonly createdAt: Date;
    readonly messages?: unknown;
  }[];
}

export interface RegisterAccountParams {
  readonly accountId: string;
  readonly username: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly refreshToken: {
    readonly tokenHash: string;
    readonly familyId: string;
    readonly expiresAt: Date;
  };
  readonly worldOutboxEvent: AuthOutboxCreateInput;
  readonly emailOutboxEvent: AuthOutboxCreateInput;
}

export type RegisterAccountResult =
  | { readonly status: 'conflict' }
  | { readonly status: 'created'; readonly account: SessionAccountRecord };
