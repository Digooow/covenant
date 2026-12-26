import { Module } from '@nestjs/common';
import { WorldModule } from '../world/world.module';
import { GatheringGateway } from './gathering.gateway';
import { GatheringNodeStore } from './gathering-node.store';
import { GatheringService } from './gathering.service';

@Module({
  imports: [WorldModule],
  providers: [GatheringNodeStore, GatheringService, GatheringGateway],
  exports: [GatheringService, GatheringGateway],
})
export class GatheringModule {}
