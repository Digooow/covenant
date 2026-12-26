import { Module } from '@nestjs/common';
import { WorldModule } from '../world/world.module';
import { WorldBuildingGateway } from './world-building.gateway';
import { WorldBuildingRepository } from './world-building.repository';
import { WorldBuildingService } from './world-building.service';
import { WorldPlacementStore } from './world-placement.store';

@Module({
  imports: [WorldModule],
  providers: [
    WorldPlacementStore,
    WorldBuildingRepository,
    WorldBuildingService,
    WorldBuildingGateway,
  ],
  exports: [WorldPlacementStore, WorldBuildingService, WorldBuildingGateway],
})
export class WorldBuildingModule {}
