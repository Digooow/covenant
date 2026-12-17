import type { AccountDataExport } from '@covenant/shared';

const ACCOUNT_EXPORT_MIME_TYPE = 'application/json;charset=utf-8';
const ACCOUNT_EXPORT_FILE_PREFIX = 'covenant-dados-';

export function buildAccountExportFileName(username: string): string {
  const safeFileUsername = username.trim().toLowerCase().replaceAll(/\s+/g, '-');
  return `${ACCOUNT_EXPORT_FILE_PREFIX}${safeFileUsername}.json`;
}

export function downloadAccountExport(data: AccountDataExport): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: ACCOUNT_EXPORT_MIME_TYPE });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = buildAccountExportFileName(data.account.username);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}
