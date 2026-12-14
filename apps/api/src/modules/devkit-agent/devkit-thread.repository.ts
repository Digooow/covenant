import { Injectable } from '@nestjs/common';
import {
  DEVKIT_AGENT_PROMPT_VERSION,
  type DevkitAgentMessage,
  type DevkitAgentProvider,
  type DevkitAgentThreadStatus,
  type DevkitPendingApproval,
} from '@covenant/shared';
import { DevkitThreadStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';

export const DEVKIT_THREAD_SUMMARY_SELECT = {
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

export const DEVKIT_THREAD_DETAIL_SELECT = {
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
  readonly status: DevkitAgentThreadStatus;
  readonly provider: DevkitAgentProvider;
  readonly modelName: string;
  readonly lastNode: string | null;
  readonly totalTokensUsed: number;
  readonly pendingApproval: DevkitPendingApproval | null;
  readonly messages: readonly DevkitAgentMessage[];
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
    const messagesJson =
      params.initialMessages as unknown as Prisma.InputJsonValue;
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

  updateThreadState(
    params: UpdateDevkitThreadStateParams,
  ): Promise<PersistedDevkitThreadDetail> {
    const approvalValue =
      params.pendingApproval === null
        ? Prisma.JsonNull
        : (params.pendingApproval as unknown as Prisma.InputJsonValue);
    const messagesJson = params.messages as unknown as Prisma.InputJsonValue;

    return this.prisma.devkitAgentThread.update({
      where: { id: params.threadId, accountId: params.accountId },
      data: {
        status: params.status,
        provider: params.provider,
        modelName: params.modelName,
        lastNode: params.lastNode,
        totalTokensUsed: params.totalTokensUsed,
        pendingApproval: approvalValue,
        messages: messagesJson,
      },
      select: DEVKIT_THREAD_DETAIL_SELECT,
    });
  }

  async claimThreadForTurn(params: {
    readonly accountId: string;
    readonly threadId: string;
    readonly expectedStatuses: readonly DevkitThreadStatus[];
    readonly expectedUpdatedAt: Date;
  }): Promise<PersistedDevkitThreadDetail | null> {
    const staleClaimBefore = new Date(Date.now() - 90_000);
    const claimed = await this.prisma.devkitAgentThread.updateMany({
      where: {
        id: params.threadId,
        accountId: params.accountId,
        status: { in: [...params.expectedStatuses] },
        updatedAt: params.expectedUpdatedAt,
        OR: [
          { lastNode: null },
          { lastNode: { not: '__in_flight__' } },
          { lastNode: '__in_flight__', updatedAt: { lt: staleClaimBefore } },
        ],
      },
      data: {
        lastNode: '__in_flight__',
      },
    });
    if (claimed.count === 0) {
      return null;
    }
    return this.findOwnedThread(params.accountId, params.threadId);
  }

  async releaseThreadClaim(params: {
    readonly accountId: string;
    readonly threadId: string;
    readonly restoreLastNode: string | null;
  }): Promise<void> {
    await this.prisma.devkitAgentThread.updateMany({
      where: {
        id: params.threadId,
        accountId: params.accountId,
        lastNode: '__in_flight__',
      },
      data: {
        lastNode: params.restoreLastNode,
      },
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
