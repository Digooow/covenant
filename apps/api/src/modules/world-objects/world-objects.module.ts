import { Module } from '@nestjs/common';
import { WorldModule } from '../world/world.module';
import { WorldObjectsController } from './world-objects.controller';
import { WorldObjectsGateway } from './world-objects.gateway';
import { WorldObjectsRepository } from './world-objects.repository';
import { WorldObjectsService } from './world-objects.service';
import { WorldRegionStore } from './world-region.store';

@Module({
  imports: [WorldModule],
  controllers: [WorldObjectsController],
  providers: [
    WorldRegionStore,
    WorldObjectsRepository,
    WorldObjectsService,
    WorldObjectsGateway,
  ],
})
export class WorldObjectsModule {}
