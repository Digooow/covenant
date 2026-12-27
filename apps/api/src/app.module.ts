import * as path from 'node:path';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConditionalModule, ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { GLOBAL_GUARD_CHAIN } from './common/guards/global-guard-chain';
import { RedisThrottlerStorage } from './common/guards/redis-throttler.storage';
import { ApiActivityMiddleware } from './common/middleware/api-activity.middleware';
import { CorrelationMiddleware } from './common/middleware/correlation.middleware';
import { StructuredLoggerService } from './common/telemetry/structured-logger.service';
import { isDevkitAgentEnabled } from './config/devkit-agent-flag';
import { validateApiEnv } from './config/env.schema';
import { InfraModule } from './infra/infra.module';
import { RedisService } from './infra/redis.service';
import { AdminModule } from './modules/admin/admin.module';
import { AuthModule } from './modules/auth/auth.module';
import { BooksModule } from './modules/books/books.module';
import { CharactersModule } from './modules/characters/characters.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { CraftingModule } from './modules/crafting/crafting.module';
import { GatheringModule } from './modules/gathering/gathering.module';
import { WorldCombatModule } from './modules/world-combat/world-combat.module';
import { WorldBuildingModule } from './modules/world-building/world-building.module';
import { WorldObjectsModule } from './modules/world-objects/world-objects.module';
import { CombatModule } from './modules/combat/combat.module';
import { DevkitAgentModule } from './modules/devkit-agent/devkit-agent.module';
import { EventsModule } from './modules/events/events.module';
import { HealthModule } from './modules/health/health.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { SystemModule } from './modules/system/system.module';
import { WeatherModule } from './modules/weather/weather.module';
import { WorldModule } from './modules/world/world.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.resolve(process.cwd(), '.env.local'),
        path.resolve(process.cwd(), '.env'),
        path.resolve(process.cwd(), '../../.env.local'),
        path.resolve(process.cwd(), '../../.env'),
        path.resolve(__dirname, '../../../../.env.local'),
        path.resolve(__dirname, '../../../../.env'),
      ],
      validate: validateApiEnv,
    }),
    ThrottlerModule.forRootAsync({
      inject: [RedisService, StructuredLoggerService],
      useFactory: (redis: RedisService, logger: StructuredLoggerService) => ({
        throttlers: [
          {
            ttl: 60_000,
            limit: 120,
          },
        ],
        storage: new RedisThrottlerStorage(redis, logger),
      }),
    }),
    InfraModule,
    NotificationsModule,
    AdminModule,
    AuthModule,
    CharactersModule,
    InventoryModule,
    CraftingModule,
    GatheringModule,
    WorldCombatModule,
    WorldBuildingModule,
    WorldObjectsModule,
    BooksModule,
    ConditionalModule.registerWhen(DevkitAgentModule, isDevkitAgentEnabled),
    WorldModule,
    WeatherModule,
    EventsModule,
    HealthModule,
    SystemModule,
    CombatModule,
  ],
  providers: GLOBAL_GUARD_CHAIN.map((useClass) => ({
    provide: APP_GUARD,
    useClass,
  })),
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, ApiActivityMiddleware).forRoutes('*');
  }
}
