import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import {
  DEVKIT_AGENT_PROMPT_VERSION,
  type DevkitAgentMessage,
  type DevkitAgentProvider,
  type DevkitAgentThreadStatus,
  type DevkitPendingApproval,
} from '@covenant/shared';
import { DevkitThreadStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';

const DEVKIT_THREAD_SUMMARY_SELECT = {
  id: true,
  title: true,
  status: true,
  provider: true,
  modelName: true,
  promptVersion: true,
  lastNode: true,
  totalTokensUsed: true,
  pendingApproval: true,
  createdAt: true,
  updatedAt: true,
} as const;

const DEVKIT_THREAD_DETAIL_SELECT = {
  ...DEVKIT_THREAD_SUMMARY_SELECT,
  messages: true,
} as const;

export interface PersistedDevkitThreadSummary {
  readonly id: string;
  readonly title: string;
  readonly status: DevkitThreadStatus;
  readonly provider: string;
  readonly modelName: string;
  readonly promptVersion: string;
  readonly lastNode: string | null;
  readonly totalTokensUsed: number;
  readonly pendingApproval: Prisma.JsonValue | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PersistedDevkitThreadDetail extends PersistedDevkitThreadSummary {
  readonly messages: Prisma.JsonValue;
}

export interface UpdateDevkitThreadStateParams {
  readonly accountId: string;
  readonly threadId: string;
  readonly claimToken: string;
  readonly status: DevkitAgentThreadStatus;
  readonly provider: DevkitAgentProvider;
  readonly modelName: string;
  readonly lastNode: string | null;
  readonly totalTokensUsed: number;
  readonly pendingApproval: DevkitPendingApproval | null;
  readonly messages: readonly DevkitAgentMessage[];
}

export interface ClaimedDevkitThread {
  readonly thread: PersistedDevkitThreadDetail;
  readonly claimToken: string;
}

/** Piso > AI_TIMEOUT_MS (120s) + MCP_TOOL_TIMEOUT_MS (120s) + margem de persistência. */
const DEVKIT_DEFAULT_CLAIM_LEASE_MS = 300_000;
const STALE_CLAIM_CONFLICT_MSG =
  'A reserva desta thread expirou ou foi assumida por outra execução.';

function toInputJsonValue(
  value: readonly DevkitAgentMessage[] | DevkitPendingApproval,
): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

@Injectable()
export class DevkitThreadRepository {
  constructor(private readonly prisma: PrismaService) {}

  createThread(params: {
    readonly accountId: string;
    readonly title: string;
    readonly provider: DevkitAgentProvider;
    readonly modelName: string;
    readonly initialMessages: readonly DevkitAgentMessage[];
  }): Promise<PersistedDevkitThreadDetail> {
    const messagesJson = toInputJsonValue(params.initialMessages);
    return this.prisma.devkitAgentThread.create({
      data: {
        accountId: params.accountId,
        title: params.title,
        status: DevkitThreadStatus.IDLE,
        provider: params.provider,
        modelName: params.modelName,
        promptVersion: DEVKIT_AGENT_PROMPT_VERSION,
        messages: messagesJson,
      },
      select: DEVKIT_THREAD_DETAIL_SELECT,
    });
  }

  findOwnedThread(
    accountId: string,
    threadId: string,
  ): Promise<PersistedDevkitThreadDetail | null> {
    return this.prisma.devkitAgentThread.findFirst({
      where: { id: threadId, accountId },
      select: DEVKIT_THREAD_DETAIL_SELECT,
    });
  }

  async listOwnedThreads(
    accountId: string,
    limit: number,
    offset: number,
  ): Promise<{
    readonly items: readonly PersistedDevkitThreadSummary[];
    readonly total: number;
  }> {
    const where = { accountId };
    const [items, total] = await Promise.all([
      this.prisma.devkitAgentThread.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
        select: DEVKIT_THREAD_SUMMARY_SELECT,
      }),
      this.prisma.devkitAgentThread.count({ where }),
    ]);
    return { items, total };
  }

  async updateThreadState(
    params: UpdateDevkitThreadStateParams,
  ): Promise<PersistedDevkitThreadDetail> {
    const approvalValue =
      params.pendingApproval === null
        ? Prisma.JsonNull
        : toInputJsonValue(params.pendingApproval);
    const messagesJson = toInputJsonValue(params.messages);

    const updated = await this.prisma.devkitAgentThread.updateMany({
      where: {
        id: params.threadId,
        accountId: params.accountId,
        claimToken: params.claimToken,
      },
      data: {
        status: params.status,
        provider: params.provider,
        modelName: params.modelName,
        lastNode: params.lastNode,
        totalTokensUsed: params.totalTokensUsed,
        pendingApproval: approvalValue,
        messages: messagesJson,
        claimToken: null,
        claimExpiresAt: null,
      },
    });
    if (updated.count !== 1) {
      throw new ConflictException(STALE_CLAIM_CONFLICT_MSG);
    }
    const detail = await this.findOwnedThread(
      params.accountId,
      params.threadId,
    );
    if (!detail) {
      throw new ConflictException(STALE_CLAIM_CONFLICT_MSG);
    }
    return detail;
  }

  async claimThreadForTurn(params: {
    readonly accountId: string;
    readonly threadId: string;
    readonly expectedStatuses: readonly DevkitThreadStatus[];
    readonly expectedUpdatedAt: Date;
    readonly leaseMs?: number;
  }): Promise<ClaimedDevkitThread | null> {
    const now = new Date();
    const claimToken = randomUUID();
    const claimExpiresAt = new Date(
      now.getTime() +
        Math.max(
          params.leaseMs ?? DEVKIT_DEFAULT_CLAIM_LEASE_MS,
          DEVKIT_DEFAULT_CLAIM_LEASE_MS,
        ),
    );
    const claimed = await this.prisma.devkitAgentThread.updateMany({
      where: {
        id: params.threadId,
        accountId: params.accountId,
        status: { in: [...params.expectedStatuses] },
        updatedAt: params.expectedUpdatedAt,
        OR: [{ claimExpiresAt: null }, { claimExpiresAt: { lt: now } }],
      },
      data: { claimToken, claimExpiresAt },
    });
    if (claimed.count === 0) {
      return null;
    }
    const thread = await this.findOwnedThread(
      params.accountId,
      params.threadId,
    );
    return thread ? { thread, claimToken } : null;
  }

  async releaseThreadClaim(params: {
    readonly accountId: string;
    readonly threadId: string;
    readonly claimToken: string;
  }): Promise<void> {
    await this.prisma.devkitAgentThread.updateMany({
      where: {
        id: params.threadId,
        accountId: params.accountId,
        claimToken: params.claimToken,
      },
      data: { claimToken: null, claimExpiresAt: null },
    });
  }

  async deleteOwnedThread(
    accountId: string,
    threadId: string,
  ): Promise<boolean> {
    const res = await this.prisma.devkitAgentThread.deleteMany({
      where: { id: threadId, accountId },
    });
    return res.count > 0;
  }
}
