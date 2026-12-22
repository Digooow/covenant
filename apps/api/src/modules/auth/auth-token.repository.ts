import { Injectable } from '@nestjs/common';
import { OutboxStatus } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';
import { ACCOUNT_SESSION_SELECT } from './account.repository';
import type { SessionAccountRecord } from './session.service';

export const MAX_ACTIVE_SESSION_FAMILIES = 50;

export interface CreateRefreshTokenParams {
  readonly accountId: string;
  readonly tokenHash: string;
  readonly familyId: string;
  readonly expiresAt: Date;
}

export interface PersistedRefreshTokenWithAccount {
  readonly id: string;
  readonly accountId: string;
  readonly familyId: string;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly account: SessionAccountRecord;
}

export interface RotateRefreshTokenParams {
  readonly existingId: string;
  readonly accountId: string;
  readonly familyId: string;
  readonly nextTokenHash: string;
  readonly nextExpiresAt: Date;
}

export interface ActiveSessionFamilyRow {
  readonly familyId: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

export interface PurgeExpiredResult {
  readonly deletedRefreshTokens: number;
  readonly deletedOutboxEvents: number;
}

@Injectable()
export class AuthTokenRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createRefreshToken(params: CreateRefreshTokenParams): Promise<void> {
    await this.prisma.refreshToken.create({
      data: {
        accountId: params.accountId,
        tokenHash: params.tokenHash,
        familyId: params.familyId,
        expiresAt: params.expiresAt,
      },
    });
  }

  findByTokenHashWithAccount(
    tokenHash: string,
  ): Promise<PersistedRefreshTokenWithAccount | null> {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        accountId: true,
        familyId: true,
        expiresAt: true,
        revokedAt: true,
        account: {
          select: ACCOUNT_SESSION_SELECT,
        },
      },
    });
  }

  rotateRefreshToken(params: RotateRefreshTokenParams): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.refreshToken.updateMany({
        where: { id: params.existingId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      if (updated.count !== 1) {
        return false;
      }

      await tx.refreshToken.create({
        data: {
          accountId: params.accountId,
          tokenHash: params.nextTokenHash,
          familyId: params.familyId,
          expiresAt: params.nextExpiresAt,
        },
      });
      return true;
    });
  }

  async findFamilyIdByTokenHash(tokenHash: string): Promise<string | null> {
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: { familyId: true },
    });
    return existing?.familyId ?? null;
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  listActiveSessionFamilies(
    accountId: string,
    now: Date = new Date(),
    limit: number = MAX_ACTIVE_SESSION_FAMILIES,
  ): Promise<ActiveSessionFamilyRow[]> {
    return this.prisma.refreshToken.findMany({
      where: {
        accountId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      distinct: ['familyId'],
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        familyId: true,
        createdAt: true,
        expiresAt: true,
      },
    });
  }

  async revokeOtherFamilies(
    accountId: string,
    currentFamilyId: string,
  ): Promise<number> {
    const updated = await this.prisma.refreshToken.updateMany({
      where: {
        accountId,
        revokedAt: null,
        familyId: { not: currentFamilyId },
      },
      data: { revokedAt: new Date() },
    });
    return updated.count;
  }

  async purgeExpiredTokensAndPublishedOutbox(
    cutoff: Date,
  ): Promise<PurgeExpiredResult> {
    // Token revogado só sai quando a família inteira já morreu: se um token
    // antigo da família fosse apagado com ela viva, o reuso dele virava um 401
    // comum em vez de derrubar a família (detecção de roubo).
    const [deletedRefreshTokens, outboxResult] = await Promise.all([
      this.prisma.$executeRaw`
        DELETE FROM "RefreshToken" AS stale
        WHERE stale."expiresAt" < ${cutoff}
           OR (
             stale."revokedAt" < ${cutoff}
             AND NOT EXISTS (
               SELECT 1 FROM "RefreshToken" AS live
               WHERE live."familyId" = stale."familyId"
                 AND live."revokedAt" IS NULL
                 AND live."expiresAt" > NOW()
             )
           )`,
      this.prisma.outboxEvent.deleteMany({
        where: {
          status: OutboxStatus.PUBLISHED,
          createdAt: { lt: cutoff },
        },
      }),
    ]);

    return {
      deletedRefreshTokens,
      deletedOutboxEvents: outboxResult.count,
    };
  }
}
