import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { OutboxStatus, type Prisma } from '@prisma/client';
import {
  type EmailNotificationEvent,
  EmailNotificationEventSchema,
  EncryptedOutboxPayloadSchema,
  KAFKA_TOPICS,
  WorldTickerEventSchema,
} from '@covenant/shared';
import { CryptoService } from '../../common/security/crypto.service';

export interface AuthOutboxCreateInput {
  readonly id: string;
  readonly aggregateType: 'Account' | 'EmailNotification';
  readonly aggregateId: string;
  readonly eventType: string;
  readonly payload: Prisma.InputJsonValue;
  readonly status: OutboxStatus;
}

@Injectable()
export class AuthOutboxPublisher {
  constructor(private readonly crypto: CryptoService) {}

  buildAccountRegisteredWorldEvent(params: {
    readonly accountId: string;
    readonly username: string;
    readonly traceId: string | null;
  }): AuthOutboxCreateInput {
    const worldEventId = randomUUID();
    const worldPayload = WorldTickerEventSchema.parse({
      eventId: worldEventId,
      eventType: 'account.registered',
      accountId: params.accountId,
      username: params.username,
      summary: `${params.username} ingressou no mundo de Covenant.`,
      occurredAt: new Date().toISOString(),
      traceId: params.traceId,
    });

    return {
      id: worldEventId,
      aggregateType: 'Account',
      aggregateId: params.accountId,
      eventType: KAFKA_TOPICS.WORLD_EVENTS,
      payload: worldPayload,
      status: OutboxStatus.PENDING,
    };
  }

  buildEncryptedEmailEvent(params: {
    readonly aggregateId: string;
    readonly template: EmailNotificationEvent['template'];
    readonly toEmail: string;
    readonly username: string;
    readonly subject: string;
    readonly otpCode?: string;
    readonly detail?: string;
    readonly traceId: string | null;
  }): AuthOutboxCreateInput {
    const eventId = randomUUID();
    const emailEvent = EmailNotificationEventSchema.parse({
      eventId,
      template: params.template,
      toEmail: params.toEmail,
      username: params.username,
      subject: params.subject,
      ...(params.otpCode ? { otpCode: params.otpCode } : {}),
      ...(params.detail ? { detail: params.detail } : {}),
      requestedAt: new Date().toISOString(),
      traceId: params.traceId,
    });

    const encryptedEnvelope = EncryptedOutboxPayloadSchema.parse({
      version: 1,
      ciphertext: this.crypto.encryptJson(emailEvent),
    });

    return {
      id: eventId,
      aggregateType: 'EmailNotification',
      aggregateId: params.aggregateId,
      eventType: KAFKA_TOPICS.NOTIFICATIONS_EMAIL,
      payload: encryptedEnvelope,
      status: OutboxStatus.PENDING,
    };
  }
}
