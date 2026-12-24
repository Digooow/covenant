import { Module } from '@nestjs/common';
import { WorldModule } from '../world/world.module';
import { CraftPendingStore } from './crafting-pending.store';
import { CraftingGateway } from './crafting.gateway';
import { CraftingRepository } from './crafting.repository';
import { CraftingService } from './crafting.service';

@Module({
  imports: [WorldModule],
  providers: [
    CraftPendingStore,
    CraftingRepository,
    CraftingService,
    CraftingGateway,
  ],
})
export class CraftingModule {}
