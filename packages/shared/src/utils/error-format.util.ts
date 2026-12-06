function formatObjectError(error: object, fallback: string): string {
  if ('message' in error && typeof error.message === 'string' && error.message.trim().length > 0) {
    return error.message;
  }
  try {
    const serialized = JSON.stringify(error);
    if (serialized && serialized !== '{}') {
      return serialized;
    }
    if ('name' in error && typeof error.name === 'string' && error.name.trim().length > 0) {
      return error.name;
    }
    return serialized || fallback;
  } catch {
    return fallback;
  }
}

export function formatUnknownError(error: unknown, fallback = 'Unknown error'): string {
  if (error instanceof Error) {
    return error.message || error.name || fallback;
  }
  if (typeof error === 'string') {
    return error.trim() ? error : fallback;
  }
  if (
    typeof error === 'number' ||
    typeof error === 'boolean' ||
    typeof error === 'bigint' ||
    typeof error === 'symbol'
  ) {
    return String(error);
  }
  if (typeof error === 'object' && error !== null) {
    return formatObjectError(error, fallback);
  }
  return fallback;
}
