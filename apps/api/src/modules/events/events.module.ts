import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { WorldModule } from '../world/world.module';
import { OutboxActivityMiddleware } from './outbox-activity.middleware';
import { EmailNotificationsConsumerService } from './email-notifications.consumer';
import { OutboxEventRepository } from './outbox-event.repository';
import { OutboxRelayService } from './outbox-relay.service';
import { WorldEventsConsumerService } from './world-events.consumer';

@Module({
  imports: [WorldModule, NotificationsModule],
  providers: [
    OutboxEventRepository,
    OutboxRelayService,
    WorldEventsConsumerService,
    EmailNotificationsConsumerService,
  ],
})
export class EventsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(OutboxActivityMiddleware).forRoutes('*');
  }
}
