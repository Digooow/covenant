/** Leitura e criação do `.env` do modo local, e a trava que impede apontar para o Neon. */
import { randomBytes } from 'node:crypto';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const PLACEHOLDER_PATTERN = /TROQUE_[A-Z0-9_]+/g;
const ENCRYPTION_KEY_PLACEHOLDER = 'TROQUE_CHAVE_AES_256_COM_NO_MINIMO_64_HEX_OU_32_CHARS';
const ENCRYPTION_KEY_BYTES = 32;
const LOCAL_SECRET_BYTES = 12;

/** Troca cada `TROQUE_*` do template por um segredo aleatório, igual em todas as ocorrências. */
export function fillEnvTemplate(
  template,
  randomHex = (bytes) => randomBytes(bytes).toString('hex'),
) {
  const secrets = new Map();
  return template.replaceAll(PLACEHOLDER_PATTERN, (placeholder) => {
    if (!secrets.has(placeholder)) {
      const bytes =
        placeholder === ENCRYPTION_KEY_PLACEHOLDER ? ENCRYPTION_KEY_BYTES : LOCAL_SECRET_BYTES;
      secrets.set(placeholder, randomHex(bytes));
    }
    return secrets.get(placeholder);
  });
}

export function parseEnvFile(content) {
  const values = new Map();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    const separator = line.indexOf('=');
    if (line.startsWith('#') || separator <= 0) continue;
    values.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return values;
}

export function isLocalDatabaseUrl(url) {
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}
