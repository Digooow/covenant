import * as z from 'zod';

export const KAFKA_TOPICS = {
  WORLD_EVENTS: 'covenant.world.events.v1',
  NOTIFICATIONS_EMAIL: 'covenant.notifications.email.v1',
  CHARACTER_EVENTS: 'covenant.character.events.v1',
  COMBAT_RESULTS: 'covenant.combat.results.v1',
  DLQ: 'covenant.dlq.v1',
} as const;

export const WorldEventTypeSchema = z.enum([
  'account.registered',
  'character.created',
  'character.updated',
  'book.published',
  'world.war.started',
  'world.war.ended',
  'world.time.changed',
  'pvp.engaged',
  'pvp.attacked',
  'pvp.ended',
]);

export type WorldEventType = z.infer<typeof WorldEventTypeSchema>;

export const WorldTickerEventSchema = z.object({
  eventId: z.uuid(),
  eventType: WorldEventTypeSchema,
  accountId: z.uuid(),
  username: z.string().min(1).max(32),
  summary: z.string().min(1).max(200),
  occurredAt: z.iso.datetime(),
  traceId: z.string().nullable(),
});

export type WorldTickerEvent = z.infer<typeof WorldTickerEventSchema>;

export const WorldTickerEventListSchema = z.array(WorldTickerEventSchema);

/**
 * O que o ticker manda para sockets anônimos de `/ws/world`: sem o id interno
 * da conta nem o traceId (o evento de cadastro saía antes da verificação de
 * e-mail e permitia enumerar contas). `parse` descarta os campos a mais.
 */
export const WorldTickerPublicEventSchema = WorldTickerEventSchema.omit({
  accountId: true,
  traceId: true,
});

export type WorldTickerPublicEvent = z.infer<typeof WorldTickerPublicEventSchema>;

export const WorldTickerPublicEventListSchema = z.array(WorldTickerPublicEventSchema);

export function toPublicWorldTickerEvent(event: WorldTickerEvent): WorldTickerPublicEvent {
  return WorldTickerPublicEventSchema.parse(event);
}

export const EmailNotificationTemplateSchema = z.enum([
  'welcome',
  'email_verification_otp',
  'password_reset_otp',
  'security_alert',
]);

export type EmailNotificationTemplate = z.infer<typeof EmailNotificationTemplateSchema>;

export const EmailNotificationEventSchema = z.object({
  eventId: z.uuid(),
  template: EmailNotificationTemplateSchema,
  toEmail: z.email(),
  username: z.string().min(1).max(32),
  subject: z.string().min(1).max(160),
  otpCode: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  detail: z.string().max(400).optional(),
  requestedAt: z.iso.datetime(),
  traceId: z.string().nullable(),
});

export type EmailNotificationEvent = z.infer<typeof EmailNotificationEventSchema>;

export const EncryptedOutboxPayloadSchema = z.object({
  version: z.literal(1),
  ciphertext: z.string().min(1),
});

export type EncryptedOutboxPayload = z.infer<typeof EncryptedOutboxPayloadSchema>;
