import { describe, expect, it } from 'vitest';
import { formatUnknownError } from './error-format.util';

describe('formatUnknownError', () => {
  it('formats Error instances using message, name, or fallback', () => {
    expect(formatUnknownError(new TypeError('Socket closed'))).toBe('Socket closed');
    expect(formatUnknownError(new RangeError(''))).toBe('RangeError');
    const unnamed = new Error('');
    unnamed.name = '';
    expect(formatUnknownError(unnamed, 'Fallback err')).toBe('Fallback err');
  });

  it('formats primitive values safely without [object Object]', () => {
    expect(formatUnknownError('Broker offline')).toBe('Broker offline');
    expect(formatUnknownError('   ', 'Empty fallback')).toBe('Empty fallback');
    expect(formatUnknownError(0)).toBe('0');
    expect(formatUnknownError(false)).toBe('false');
    expect(formatUnknownError(42n)).toBe('42');
    expect(formatUnknownError(Symbol('tok'))).toBe('Symbol(tok)');
    expect(formatUnknownError(null)).toBe('Unknown error');
    expect(formatUnknownError(undefined, 'Missing')).toBe('Missing');
    expect(formatUnknownError(() => 'noop')).toBe('Unknown error');
  });

  it('formats plain objects, message-bearing objects, and circular objects', () => {
    expect(formatUnknownError({ message: 'Kafka timeout' })).toBe('Kafka timeout');
    expect(formatUnknownError({ detail: 'WebGL context lost', code: 500 })).toBe(
      '{"detail":"WebGL context lost","code":500}',
    );
    expect(formatUnknownError({ name: 'AbortError' })).toBe('{"name":"AbortError"}');
    const nonEnumNamed = Object.defineProperty({}, 'name', {
      value: 'AbortError',
    });
    expect(formatUnknownError(nonEnumNamed)).toBe('AbortError');
    expect(formatUnknownError({})).toBe('{}');

    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    expect(formatUnknownError(circular, 'Circular fallback')).toBe('Circular fallback');
  });
});
