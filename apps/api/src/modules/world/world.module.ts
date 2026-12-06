import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WorldLastPositionStore } from './world-last-position.store';
import { WorldPresenceEventsPublisher } from './world-presence-events.publisher';
import { WorldPresenceStore } from './world-presence.store';
import { WorldSocketSessionResolver } from './world-socket-session.resolver';
import { WorldSyncGateway } from './world-sync.gateway';
import { WorldSyncService } from './world-sync.service';
import { WorldGateway } from './world.gateway';

@Module({
  imports: [AuthModule],
  providers: [
    WorldGateway,
    WorldSyncGateway,
    WorldSyncService,
    WorldPresenceStore,
    WorldLastPositionStore,
    WorldPresenceEventsPublisher,
    WorldSocketSessionResolver,
  ],
  exports: [WorldGateway],
})
export class WorldModule {}
