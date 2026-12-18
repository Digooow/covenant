import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type CombatAction,
  CombatActionSchema,
  type CombatMatchState,
} from '@covenant/shared';
import {
  type AuthenticatedAccount,
  CurrentAccount,
} from '../../common/decorators/current-account.decorator';
import { Roles, Scopes } from '../../common/decorators/rbac.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CombatService } from './combat.service';

const TURN_THROTTLE = { default: { limit: 60, ttl: 60_000 } };

@Roles('PLAYER', 'MODERATOR', 'ADMIN')
@Controller('combat/matches')
export class CombatController {
  constructor(private readonly combat: CombatService) {}

  @Scopes('character:write')
  @Throttle(TURN_THROTTLE)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  startMatch(
    @CurrentAccount() account: AuthenticatedAccount,
  ): Promise<CombatMatchState> {
    return this.combat.startMatch(account.accountId);
  }

  @Scopes('character:read')
  @Get('current')
  getCurrentMatch(
    @CurrentAccount() account: AuthenticatedAccount,
  ): Promise<CombatMatchState> {
    return this.combat.getCurrentMatch(account.accountId);
  }

  @Scopes('character:write')
  @Throttle(TURN_THROTTLE)
  @Post('current/actions')
  @HttpCode(HttpStatus.OK)
  submitAction(
    @CurrentAccount() account: AuthenticatedAccount,
    @Body(new ZodValidationPipe(CombatActionSchema)) action: CombatAction,
  ): Promise<CombatMatchState> {
    return this.combat.submitAction(account.accountId, action);
  }
}
