import { Module } from '@nestjs/common';
import { CombatMatchStore } from './combat-match.store';
import { CombatController } from './combat.controller';
import { CombatService } from './combat.service';

@Module({
  controllers: [CombatController],
  providers: [CombatMatchStore, CombatService],
})
export class CombatModule {}
