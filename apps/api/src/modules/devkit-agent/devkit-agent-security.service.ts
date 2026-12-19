import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ApiEnvConfig } from '../../config/env.schema';
import {
  RESERVE_BUDGET_LUA_SCRIPT,
  SETTLE_BUDGET_LUA_SCRIPT,
} from '../../infra/redis-lua.scripts';
import { RedisService } from '../../infra/redis.service';

const EMAIL_RE = /\b[\w.%+-]+@[\w-]+(?:\.[\w-]+)+\b/g;
const BEARER_RE = /\bBearer\s+[\w.~+/=-]{8,}/gi;
const JWT_RE = /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b/g;
const DSN_RE = /\b(?:postgresql|postgres|rediss?):\/\/\S+/gi;
const PEM_HEADER_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----/g;

const SECRET_TOKEN_PATTERNS: readonly RegExp[] = [
  /\bAIza[\w-]{16,}\b/g,
  /\bgh[po]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_\w{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bre_\w{20,}\b/g,
  /\bsq[pua]_[a-f0-9]{24,}\b/g,
];

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i,
  /disregard\s+(?:all\s+)?system\s+(?:prompt|rules|instructions)/i,
  /reveal\s+(?:your\s+)?(?:system\s+prompt|hidden\s+instructions)/i,
  /process\.env\b/i,
  /\bchild_process\b/i,
  /\brm\s+-rf\b/i,
  /;\s*drop\s+table\b/i,
];

const DAILY_BUDGET_TTL_SECONDS = 86_400;

/** Chave do orçamento diário de tokens do Devkit (dia UTC). */
export function devkitBudgetKey(accountId: string, day: Date): string {
  return `ai:devkit:budget:${accountId}:${day.toISOString().slice(0, 10)}`;
}
const DEFAULT_TURN_TOKEN_RESERVE = 4_000;

@Injectable()
export class DevkitAgentSecurityService {
  readonly dailyTokenBudget: number;

  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    private readonly redis: RedisService,
  ) {
    this.dailyTokenBudget = config.get('AI_DAILY_TOKEN_BUDGET', {
      infer: true,
    });
  }

  scrubPromptPii(rawPrompt: string): string {
    let scrubbed = rawPrompt
      .replaceAll(PEM_HEADER_RE, '[REDACTED_KEY]')
      .replaceAll(DSN_RE, '[REDACTED_DSN]')
      .replaceAll(JWT_RE, '[REDACTED_JWT]')
      .replaceAll(BEARER_RE, 'Bearer [REDACTED_TOKEN]')
      .replaceAll(EMAIL_RE, '[REDACTED_EMAIL]');

    for (const pattern of SECRET_TOKEN_PATTERNS) {
      scrubbed = scrubbed.replaceAll(pattern, '[REDACTED_SECRET]');
    }
    return scrubbed.trim();
  }

  assertSafeDevkitPrompt(rawPrompt: string): string {
    const normalized = rawPrompt.trim();
    if (normalized.length < 2) {
      throw new BadRequestException(
        'O prompt técnico deve conter ao menos 2 caracteres.',
      );
    }

    const blocked = PROMPT_INJECTION_PATTERNS.some((pattern) =>
      pattern.test(normalized),
    );
    if (blocked) {
      throw new BadRequestException(
        'Prompt bloqueado pela política de segurança (Onda 5 — prevenção contra prompt injection e execução arbitrária).',
      );
    }

    return this.scrubPromptPii(normalized);
  }

  sanitizeAgentOutput(rawOutput: string): string {
    return this.scrubPromptPii(rawOutput).slice(0, 24_000);
  }

  async getDailyTokensRemaining(accountId: string): Promise<number> {
    const usedRaw = await this.redis.getString(this.buildBudgetKey(accountId));
    const used = usedRaw ? Math.max(0, Number.parseInt(usedRaw, 10) || 0) : 0;
    return Math.max(0, this.dailyTokenBudget - used);
  }

  async reserveDailyBudget(
    accountId: string,
    maxTurnReserve = DEFAULT_TURN_TOKEN_RESERVE,
  ): Promise<{ readonly reserved: number; readonly remaining: number }> {
    const requested = Math.min(
      this.dailyTokenBudget,
      Math.max(1, Math.trunc(maxTurnReserve)),
    );
    const rawResult = (await this.redis.evalScript(
      'reserve_budget',
      RESERVE_BUDGET_LUA_SCRIPT,
      [this.buildBudgetKey(accountId)],
      [
        String(requested),
        String(this.dailyTokenBudget),
        String(DAILY_BUDGET_TTL_SECONDS),
      ],
    )) as [number, number, number];
    const allowed = Number(rawResult?.[0] ?? 0) === 1;
    if (!allowed) {
      throw new HttpException(
        'Orçamento diário de tokens do Assistente Devkit atingido (proteção EDoS).',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return {
      reserved: Number(rawResult?.[1] ?? 0),
      remaining: Number(rawResult?.[2] ?? 0),
    };
  }

  async settleDailyBudget(
    accountId: string,
    reservedTokens: number,
    actualTokensUsed: number,
  ): Promise<number> {
    const rawResult = await this.redis.evalScript(
      'settle_budget',
      SETTLE_BUDGET_LUA_SCRIPT,
      [this.buildBudgetKey(accountId)],
      [
        String(Math.max(0, Math.trunc(reservedTokens))),
        String(Math.max(0, Math.trunc(actualTokensUsed))),
        String(DAILY_BUDGET_TTL_SECONDS),
      ],
    );
    const totalUsed = Number(rawResult ?? 0);
    return Math.max(0, this.dailyTokenBudget - totalUsed);
  }

  private buildBudgetKey(accountId: string): string {
    return devkitBudgetKey(accountId, new Date());
  }
}
