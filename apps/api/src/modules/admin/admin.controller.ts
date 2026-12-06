import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type AdminDatabaseQuery,
  AdminDatabaseQuerySchema,
  type AdminRedisPurgeInput,
  AdminRedisPurgeInputSchema,
  type AdminRedisQuery,
  AdminRedisQuerySchema,
  type AdminUsersQuery,
  AdminUsersQuerySchema,
} from '@covenant/shared';
import {
  type AuthenticatedAccount,
  CurrentAccount,
} from '../../common/decorators/current-account.decorator';
import { Roles, Scopes } from '../../common/decorators/rbac.decorator';
import { AccountThrottlerGuard } from '../../common/guards/account-throttler.guard';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AdminMfaGuard } from './admin-mfa.guard';
import { AdminService } from './admin.service';

@Roles('ADMIN')
@Scopes('ops:admin')
@UseGuards(AdminMfaGuard, AccountThrottlerGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('overview')
  getOverview() {
    return this.adminService.getOverview();
  }

  @Get('users')
  listUsers(
    @CurrentAccount() account: AuthenticatedAccount,
    @Query(new ZodValidationPipe(AdminUsersQuerySchema)) query: AdminUsersQuery,
    @Req() req: Partial<RequestWithTrace>,
  ) {
    return this.adminService.listUsers(account, query, req.traceId ?? null);
  }

  @Get('database/summary')
  getDatabaseSummary(
    @CurrentAccount() account: AuthenticatedAccount,
    @Query(new ZodValidationPipe(AdminDatabaseQuerySchema))
    query: AdminDatabaseQuery,
    @Req() req: Partial<RequestWithTrace>,
  ) {
    return this.adminService.getDatabaseSummary(
      account,
      query,
      req.traceId ?? null,
    );
  }

  @Post('database/outbox/:eventId/retry')
  retryOutboxEvent(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Req() req: Partial<RequestWithTrace>,
  ) {
    return this.adminService.retryOutboxEvent(
      account,
      eventId,
      req.traceId ?? null,
    );
  }

  @Get('redis/summary')
  getRedisSummary(
    @CurrentAccount() account: AuthenticatedAccount,
    @Query(new ZodValidationPipe(AdminRedisQuerySchema)) query: AdminRedisQuery,
    @Req() req: Partial<RequestWithTrace>,
  ) {
    return this.adminService.getRedisSummary(
      account,
      query,
      req.traceId ?? null,
    );
  }

  @Delete('redis/cache')
  purgeRedisCache(
    @CurrentAccount() account: AuthenticatedAccount,
    @Body(new ZodValidationPipe(AdminRedisPurgeInputSchema))
    body: AdminRedisPurgeInput,
    @Req() req: Partial<RequestWithTrace>,
  ) {
    return this.adminService.purgeRedisCache(
      account,
      body,
      req.traceId ?? null,
    );
  }

  @Get('kafka/summary')
  getKafkaSummary(
    @CurrentAccount() account: AuthenticatedAccount,
    @Req() req: Partial<RequestWithTrace>,
  ) {
    return this.adminService.getKafkaSummary(account, req.traceId ?? null);
  }

  @Get('telemetry')
  getTelemetry(
    @CurrentAccount() account: AuthenticatedAccount,
    @Req() req: Partial<RequestWithTrace>,
  ) {
    return this.adminService.getTelemetry(account, req.traceId ?? null);
  }
}
