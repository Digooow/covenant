const SENSITIVE_KEY_PATTERN =
  /(password|passwd|secret|token|cookie|authorization|apikey|api_key|otp|codeverifier|privatekey)/i;
const BEARER_PATTERN = /Bearer\s+[A-Z0-9\-._~+/]+=*/gi;
const JWT_PATTERN =
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const AUTH_HEADER_PAIR_PATTERN =
  /\b(authorization|cookie|set-cookie)\s*[:=]\s*([^\s;,]+)/gi;
const SENSITIVE_QUERY_PATTERN =
  /([?&](?:code|state|token|access_token|id_token|refresh_token|password|secret|otp|otpCode|api_key|apikey)=)([^&#\s]+)/gi;
const MAX_LOG_DEPTH = 4;
const PEM_BEGIN_PREFIX = '-----BEGIN ';
const PEM_END_PREFIX = '-----END ';
const PEM_KEY_SUFFIX = 'PRIVATE KEY-----';
const MAX_PEM_LABEL_LENGTH = 64;

function isAsciiUpperOrDigitOrSpace(cp: number | undefined): boolean {
  if (cp === undefined) {
    return false;
  }
  return cp === 32 || (cp >= 48 && cp <= 57) || (cp >= 65 && cp <= 90);
}

function isPemLabel(segment: string): boolean {
  if (segment.length > MAX_PEM_LABEL_LENGTH) {
    return false;
  }
  for (let i = 0; i < segment.length; i += 1) {
    if (!isAsciiUpperOrDigitOrSpace(segment.codePointAt(i))) {
      return false;
    }
  }
  return true;
}

function findPemMarkerEnd(
  raw: string,
  prefixStart: number,
  prefixLength: number,
): number {
  const labelStart = prefixStart + prefixLength;
  const suffixIdx = raw.indexOf(PEM_KEY_SUFFIX, labelStart);
  if (suffixIdx === -1 || suffixIdx - labelStart > MAX_PEM_LABEL_LENGTH) {
    return -1;
  }
  if (!isPemLabel(raw.slice(labelStart, suffixIdx))) {
    return -1;
  }
  return suffixIdx + PEM_KEY_SUFFIX.length;
}

function findNextPemClosingEnd(raw: string, searchFrom: number): number {
  let cursor = searchFrom;
  while (cursor < raw.length) {
    const endIdx = raw.indexOf(PEM_END_PREFIX, cursor);
    if (endIdx === -1) {
      return -1;
    }
    const markerEnd = findPemMarkerEnd(raw, endIdx, PEM_END_PREFIX.length);
    if (markerEnd !== -1) {
      return markerEnd;
    }
    cursor = endIdx + PEM_END_PREFIX.length;
  }
  return -1;
}

/** Redacts PEM private key blocks in O(n) time without backtracking regexes. */
function redactPemPrivateKeys(raw: string): string {
  let cursor = 0;
  let out = '';

  while (cursor < raw.length) {
    const beginIdx = raw.indexOf(PEM_BEGIN_PREFIX, cursor);
    if (beginIdx === -1) {
      break;
    }
    const headerEnd = findPemMarkerEnd(raw, beginIdx, PEM_BEGIN_PREFIX.length);
    if (headerEnd === -1) {
      out += raw.slice(cursor, beginIdx + PEM_BEGIN_PREFIX.length);
      cursor = beginIdx + PEM_BEGIN_PREFIX.length;
      continue;
    }
    const closingEnd = findNextPemClosingEnd(raw, headerEnd);
    if (closingEnd === -1) {
      break;
    }
    out += `${raw.slice(cursor, beginIdx)}[REDACTED_PEM_KEY]`;
    cursor = closingEnd;
  }

  return cursor === 0 ? raw : `${out}${raw.slice(cursor)}`;
}

function isAsciiAlphaCode(cp: number | undefined): boolean {
  if (cp === undefined) {
    return false;
  }
  return (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122);
}

function isWordCode(cp: number | undefined): boolean {
  if (cp === undefined) {
    return false;
  }
  return isAsciiAlphaCode(cp) || (cp >= 48 && cp <= 57) || cp === 95;
}

function isEmailLocalCode(cp: number | undefined): boolean {
  if (isWordCode(cp)) {
    return true;
  }
  return cp === 46 || cp === 37 || cp === 43 || cp === 45;
}

function isEmailDomainCode(cp: number | undefined): boolean {
  if (cp === undefined) {
    return false;
  }
  return (
    isAsciiAlphaCode(cp) || (cp >= 48 && cp <= 57) || cp === 46 || cp === 45
  );
}

function resolveEmailLocalStart(
  raw: string,
  atIdx: number,
  minStart: number,
): number {
  let left = atIdx;
  while (left > minStart && isEmailLocalCode(raw.codePointAt(left - 1))) {
    left -= 1;
  }
  while (left < atIdx && !isWordCode(raw.codePointAt(left))) {
    left += 1;
  }
  if (left >= atIdx) {
    return -1;
  }
  if (left > 0 && isWordCode(raw.codePointAt(left - 1))) {
    return -1;
  }
  return left;
}

function resolveEmailDomainEnd(raw: string, atIdx: number): number {
  let right = atIdx + 1;
  while (right < raw.length && isEmailDomainCode(raw.codePointAt(right))) {
    right += 1;
  }
  while (right > atIdx + 1 && raw.codePointAt(right - 1) === 46) {
    right -= 1;
  }
  const lastDot = raw.lastIndexOf('.', right - 1);
  if (lastDot <= atIdx + 1 || right - (lastDot + 1) < 2) {
    return -1;
  }
  for (let i = lastDot + 1; i < right; i += 1) {
    if (!isAsciiAlphaCode(raw.codePointAt(i))) {
      return -1;
    }
  }
  if (right < raw.length && isWordCode(raw.codePointAt(right))) {
    return -1;
  }
  return right;
}

/** Redacts e-mail addresses in O(n) time without polynomial backtracking. */
function redactEmails(raw: string): string {
  let cursor = 0;
  let out = '';

  while (cursor < raw.length) {
    const atIdx = raw.indexOf('@', cursor);
    if (atIdx === -1) {
      break;
    }
    const localStart = resolveEmailLocalStart(raw, atIdx, cursor);
    const domainEnd =
      localStart === -1 ? -1 : resolveEmailDomainEnd(raw, atIdx);
    if (localStart === -1 || domainEnd === -1) {
      out += raw.slice(cursor, atIdx + 1);
      cursor = atIdx + 1;
      continue;
    }
    out += `${raw.slice(cursor, localStart)}[REDACTED_EMAIL]`;
    cursor = domainEnd;
  }

  return cursor === 0 ? raw : `${out}${raw.slice(cursor)}`;
}

export function redactSensitiveText(raw: string): string {
  const withoutPem = redactPemPrivateKeys(raw);
  const withoutTokens = withoutPem
    .replaceAll(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replaceAll(JWT_PATTERN, '[REDACTED_JWT]')
    .replaceAll(AUTH_HEADER_PAIR_PATTERN, '$1=[REDACTED]')
    .replaceAll(SENSITIVE_QUERY_PATTERN, '$1[REDACTED]');
  return redactEmails(withoutTokens);
}

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > MAX_LOG_DEPTH) {
    return '[TRUNCATED]';
  }
  if (typeof value === 'string') {
    return redactSensitiveText(value);
  }
  if (value instanceof Error) {
    return redactSensitiveText(value.message);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogValue(item, depth + 1));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, entryValue] of Object.entries(value)) {
    sanitized[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? '[REDACTED]'
      : sanitizeLogValue(entryValue, depth + 1);
  }
  return sanitized;
}
