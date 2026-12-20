import { Module } from '@nestjs/common';
import { CharacterSkillsRepository } from './character-skills.repository';
import { CharacterSkillsService } from './character-skills.service';
import { InventoryController } from './inventory.controller';
import { InventoryRepository } from './inventory.repository';
import { InventoryService } from './inventory.service';

@Module({
  controllers: [InventoryController],
  providers: [
    InventoryRepository,
    InventoryService,
    CharacterSkillsRepository,
    CharacterSkillsService,
  ],
  exports: [InventoryService, CharacterSkillsService],
})
export class InventoryModule {}
