import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type DevkitAgentCatalogResponse,
  type DevkitAgentThreadDetail,
  type DevkitAgentThreadListResponse,
  DevkitThreadIdParamSchema,
  type ListDevkitThreadsQuery,
  ListDevkitThreadsQuerySchema,
  type ResumeDevkitAgentApprovalInput,
  ResumeDevkitAgentApprovalSchema,
  type RunDevkitAgentInput,
  RunDevkitAgentInputSchema,
} from '@covenant/shared';
import {
  type AuthenticatedAccount,
  CurrentAccount,
} from '../../common/decorators/current-account.decorator';
import { Roles, Scopes } from '../../common/decorators/rbac.decorator';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { AdminMfaGuard } from '../admin/admin-mfa.guard';
import { DevkitAgentService } from './devkit-agent.service';

@Roles('ADMIN')
@Scopes('devkit:run')
@UseGuards(AdminMfaGuard)
@Controller('devkit-agent')
export class DevkitAgentController {
  constructor(private readonly devkitAgentService: DevkitAgentService) {}

  @Get('catalog')
  getCatalog(
    @CurrentAccount() account: AuthenticatedAccount,
  ): Promise<DevkitAgentCatalogResponse> {
    return this.devkitAgentService.getCatalog(account.accountId);
  }

  @Get('threads')
  listThreads(
    @CurrentAccount() account: AuthenticatedAccount,
    @Query(new ZodValidationPipe(ListDevkitThreadsQuerySchema))
    query: ListDevkitThreadsQuery,
  ): Promise<DevkitAgentThreadListResponse> {
    return this.devkitAgentService.listThreads(account.accountId, query);
  }

  @Get('threads/:threadId')
  getThread(
    @CurrentAccount() account: AuthenticatedAccount,
    @Param('threadId', new ZodValidationPipe(DevkitThreadIdParamSchema))
    threadId: string,
  ): Promise<DevkitAgentThreadDetail> {
    return this.devkitAgentService.getThread(account.accountId, threadId);
  }

  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('runs')
  @HttpCode(HttpStatus.OK)
  runPrompt(
    @CurrentAccount() account: AuthenticatedAccount,
    @Req() req: RequestWithTrace,
    @Body(new ZodValidationPipe(RunDevkitAgentInputSchema))
    body: RunDevkitAgentInput,
  ): Promise<DevkitAgentThreadDetail> {
    return this.devkitAgentService.runPrompt({
      accountId: account.accountId,
      actorRole: account.role,
      input: body,
      traceId: req.traceId ?? null,
    });
  }

  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('threads/:threadId/resume')
  @HttpCode(HttpStatus.OK)
  resumeApproval(
    @CurrentAccount() account: AuthenticatedAccount,
    @Req() req: RequestWithTrace,
    @Param('threadId', new ZodValidationPipe(DevkitThreadIdParamSchema))
    threadId: string,
    @Body(new ZodValidationPipe(ResumeDevkitAgentApprovalSchema))
    body: ResumeDevkitAgentApprovalInput,
  ): Promise<DevkitAgentThreadDetail> {
    return this.devkitAgentService.resumeApproval({
      accountId: account.accountId,
      actorRole: account.role,
      threadId,
      input: body,
      traceId: req.traceId ?? null,
    });
  }

  @Delete('threads/:threadId')
  @HttpCode(HttpStatus.OK)
  deleteThread(
    @CurrentAccount() account: AuthenticatedAccount,
    @Req() req: RequestWithTrace,
    @Param('threadId', new ZodValidationPipe(DevkitThreadIdParamSchema))
    threadId: string,
  ): Promise<{ readonly deleted: true; readonly threadId: string }> {
    return this.devkitAgentService.deleteThread({
      accountId: account.accountId,
      actorRole: account.role,
      threadId,
      traceId: req.traceId ?? null,
    });
  }
}
