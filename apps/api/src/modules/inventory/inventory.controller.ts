import { Controller, Get, Param } from '@nestjs/common';
import {
  CharacterIdParamSchema,
  type CharacterInventoryResponse,
  type CharacterSkillsResponse,
} from '@covenant/shared';
import {
  type AuthenticatedAccount,
  CurrentAccount,
} from '../../common/decorators/current-account.decorator';
import { Roles, Scopes } from '../../common/decorators/rbac.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CharacterSkillsService } from './character-skills.service';
import { InventoryService } from './inventory.service';

@Controller('characters')
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly skillsService: CharacterSkillsService,
  ) {}

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('character:read')
  @Get(':id/inventory')
  getInventory(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', new ZodValidationPipe(CharacterIdParamSchema)) id: string,
  ): Promise<CharacterInventoryResponse> {
    return this.inventoryService.getInventory(account.accountId, id);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('character:read')
  @Get(':id/skills')
  getSkills(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', new ZodValidationPipe(CharacterIdParamSchema)) id: string,
  ): Promise<CharacterSkillsResponse> {
    return this.skillsService.getSkills(account.accountId, id);
  }
}
