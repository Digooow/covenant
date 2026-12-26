import { Module } from '@nestjs/common';
import { WorldModule } from '../world/world.module';
import { WorldCombatGateway } from './world-combat.gateway';
import { WorldCombatLeaseStore } from './world-combat-lease.store';
import { WorldCombatSimulationService } from './world-combat-simulation.service';

@Module({
  imports: [WorldModule],
  providers: [
    WorldCombatLeaseStore,
    WorldCombatSimulationService,
    WorldCombatGateway,
  ],
  exports: [WorldCombatSimulationService, WorldCombatGateway],
})
export class WorldCombatModule {}
