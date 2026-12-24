import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { CharactersModule } from '../characters/characters.module';
import {
  WEBSOCKET_EDGE_POLICY,
  createWebSocketEdgePolicy,
} from './websocket-edge-policy';
import { WorldLastPositionStore } from './world-last-position.store';
import { WorldPresenceStore } from './world-presence.store';
import { WorldSocketSessionResolver } from './world-socket-session.resolver';
import { WorldSyncGateway } from './world-sync.gateway';
import { WorldSyncService } from './world-sync.service';
import { WorldGateway } from './world.gateway';

@Module({
  imports: [AuthModule, CharactersModule],
  providers: [
    {
      provide: WEBSOCKET_EDGE_POLICY,
      inject: [ConfigService],
      useFactory: createWebSocketEdgePolicy,
    },
    WorldGateway,
    WorldSyncGateway,
    WorldSyncService,
    WorldPresenceStore,
    WorldLastPositionStore,
    WorldSocketSessionResolver,
  ],
  exports: [WorldGateway, WorldSyncService, WEBSOCKET_EDGE_POLICY],
})
export class WorldModule {}
