import type {
  ActiveSessionFamily,
  SecurityOverviewResponse,
  TotpSetupResponse,
} from '@covenant/shared';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';

export type SecurityOverviewState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly data: SecurityOverviewResponse };

export type ActiveSessionsState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly sessions: readonly ActiveSessionFamily[] };

export type TotpSetupUiState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'qr-ready'; readonly data: TotpSetupResponse }
  | { readonly status: 'enabled'; readonly backupCodes: readonly string[] }
  | { readonly status: 'error'; readonly message: string };

export interface SecurityFeedback {
  readonly tone: 'ok' | 'error';
  readonly text: string;
}

export const DEFAULT_SEC_ERROR = 'Não foi possível concluir a operação de segurança.';

export function isPasskeyCreationOptions(
  value: unknown,
): value is PublicKeyCredentialCreationOptionsJSON {
  return (
    typeof value === 'object' &&
    value !== null &&
    'challenge' in value &&
    'rp' in value &&
    'user' in value &&
    'pubKeyCredParams' in value
  );
}
