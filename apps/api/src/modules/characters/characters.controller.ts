import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type AllocateAttributesInput,
  AllocateAttributesSchema,
  CharacterIdParamSchema,
  type CharacterListResponse,
  type CharacterSheet,
  type CreateCharacterInput,
  CreateCharacterSchema,
  type ListCharactersQuery,
  ListCharactersQuerySchema,
  type UpdateCharacterAppearanceInput,
  UpdateCharacterAppearanceSchema,
} from '@covenant/shared';
import {
  type AuthenticatedAccount,
  CurrentAccount,
} from '../../common/decorators/current-account.decorator';
import { Roles, Scopes } from '../../common/decorators/rbac.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CharactersService } from './characters.service';

@Controller('characters')
export class CharactersController {
  constructor(private readonly charactersService: CharactersService) {}

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('character:read')
  @Get()
  listCharacters(
    @CurrentAccount() account: AuthenticatedAccount,
    @Query(new ZodValidationPipe(ListCharactersQuerySchema))
    query: ListCharactersQuery,
  ): Promise<CharacterListResponse> {
    return this.charactersService.listCharacters(account.accountId, query);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('character:read')
  @Get(':id')
  getCharacter(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', new ZodValidationPipe(CharacterIdParamSchema)) id: string,
  ): Promise<CharacterSheet> {
    return this.charactersService.getCharacterById(account.accountId, id);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('character:write')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  createCharacter(
    @CurrentAccount() account: AuthenticatedAccount,
    @Body(new ZodValidationPipe(CreateCharacterSchema))
    body: CreateCharacterInput,
  ): Promise<CharacterSheet> {
    return this.charactersService.createCharacter(account.accountId, body);
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('character:write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post(':id/attributes/allocate')
  @HttpCode(HttpStatus.OK)
  allocateAttributes(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', new ZodValidationPipe(CharacterIdParamSchema)) id: string,
    @Body(new ZodValidationPipe(AllocateAttributesSchema))
    body: AllocateAttributesInput,
  ): Promise<CharacterSheet> {
    return this.charactersService.allocateAttributePoints(
      account.accountId,
      id,
      body,
    );
  }

  @Roles('PLAYER', 'MODERATOR', 'ADMIN')
  @Scopes('character:write')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Patch(':id/appearance')
  updateAppearance(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('id', new ZodValidationPipe(CharacterIdParamSchema)) id: string,
    @Body(new ZodValidationPipe(UpdateCharacterAppearanceSchema))
    body: UpdateCharacterAppearanceInput,
  ): Promise<CharacterSheet> {
    return this.charactersService.updateAppearance(account.accountId, id, body);
  }
}
