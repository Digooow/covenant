import { Injectable, LoggerService } from '@nestjs/common';
import {
  SeverityNumber,
  isSpanContextValid,
  logs,
  trace,
} from '@opentelemetry/api';
import { sanitizeLogValue } from './log-redactor.util';

export { redactSensitiveText, sanitizeLogValue } from './log-redactor.util';

export type LogLevel = 'info' | 'warn' | 'error' | 'debug';

interface LogEmitMeta {
  readonly context?: string;
  readonly errorCode?: string;
  readonly traceId?: string | null;
  readonly spanId?: string | null;
}

interface StructuredLogPayload {
  readonly timestamp: string;
  readonly level: LogLevel;
  readonly service_name: string;
  readonly trace_id: string | null;
  readonly span_id: string | null;
  readonly error_code: string | null;
  readonly message: string;
  readonly context?: string;
}

const OTEL_SEVERITY_MAP: Readonly<Record<LogLevel, SeverityNumber>> = {
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
};

function resolveTraceIds(meta?: LogEmitMeta): {
  readonly traceId: string | null;
  readonly spanId: string | null;
} {
  const activeCtx = trace.getActiveSpan()?.spanContext();
  const validActive =
    activeCtx && isSpanContextValid(activeCtx) ? activeCtx : null;
  return {
    traceId: meta?.traceId ?? validActive?.traceId ?? null,
    spanId: meta?.spanId ?? validActive?.spanId ?? null,
  };
}

function buildOtelLogAttributes(
  serviceName: string,
  traceId: string | null,
  spanId: string | null,
  meta?: LogEmitMeta,
): Record<string, string> {
  const attrs: Record<string, string> = { 'service.name': serviceName };
  if (meta?.context) attrs['context'] = meta.context;
  if (meta?.errorCode) attrs['error_code'] = meta.errorCode;
  if (traceId) attrs['trace_id'] = traceId;
  if (spanId) attrs['span_id'] = spanId;
  return attrs;
}

@Injectable()
export class StructuredLoggerService implements LoggerService {
  private readonly serviceName = 'covenant-api';

  log(message: unknown, context?: string): void {
    this.emit('info', message, { context });
  }

  warn(message: unknown, context?: string): void {
    this.emit('warn', message, { context });
  }

  error(message: unknown, trace?: string, context?: string): void {
    this.emit('error', message, {
      context,
      errorCode: 'INTERNAL_LOG_ERROR',
      traceId: trace?.length === 32 ? trace : null,
    });
  }

  debug(message: unknown, context?: string): void {
    this.emit('debug', message, { context });
  }

  emitEvent(level: LogLevel, message: string, meta?: LogEmitMeta): void {
    this.emit(level, message, meta);
  }

  private emit(level: LogLevel, message: unknown, meta?: LogEmitMeta): void {
    const ids = resolveTraceIds(meta);
    const sanitized = sanitizeLogValue(message);
    const serializedMessage =
      typeof sanitized === 'string'
        ? sanitized
        : (JSON.stringify(sanitized) ?? '');

    const payload: StructuredLogPayload = {
      timestamp: new Date().toISOString(),
      level,
      service_name: this.serviceName,
      trace_id: ids.traceId,
      span_id: ids.spanId,
      error_code: meta?.errorCode ?? null,
      message: serializedMessage,
      ...(meta?.context ? { context: meta.context } : {}),
    };

    logs.getLogger(this.serviceName).emit({
      severityNumber: OTEL_SEVERITY_MAP[level],
      severityText: level.toUpperCase(),
      body: serializedMessage,
      attributes: buildOtelLogAttributes(
        this.serviceName,
        ids.traceId,
        ids.spanId,
        meta,
      ),
    });

    const line = `${JSON.stringify(payload)}\n`;
    if (level === 'error') {
      process.stderr.write(line);
      return;
    }
    process.stdout.write(line);
  }
}
