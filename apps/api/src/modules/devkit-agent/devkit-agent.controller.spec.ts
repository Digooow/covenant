import type { AuthenticatedAccount } from '../../common/decorators/current-account.decorator';
import type { RequestWithTrace } from '../../common/middleware/correlation.middleware';
import { DevkitAgentController } from './devkit-agent.controller';
import type { DevkitAgentService } from './devkit-agent.service';

const ADMIN_ACCOUNT: AuthenticatedAccount = {
  accountId: '550e8400-e29b-41d4-a716-446655440001',
  username: 'Warden',
  role: 'ADMIN',
  sessionState: 'AUTHENTICATED',
  familyId: '550e8400-e29b-41d4-a716-446655440099',
  sidHash: 'hash',
};

describe('DevkitAgentController', () => {
  function setup() {
    const service = {
      getCatalog: jest.fn().mockResolvedValue({ tools: [] }),
      listThreads: jest
        .fn()
        .mockResolvedValue({ threads: [], nextCursor: null }),
      getThread: jest.fn().mockResolvedValue({ threadId: 't-1' }),
      runPrompt: jest.fn().mockResolvedValue({ threadId: 't-1' }),
      resumeApproval: jest.fn().mockResolvedValue({ threadId: 't-1' }),
      deleteThread: jest
        .fn()
        .mockResolvedValue({ deleted: true, threadId: 't-1' }),
    } as unknown as jest.Mocked<DevkitAgentService>;
    return { service, controller: new DevkitAgentController(service) };
  }

  it('delegates catalog, thread queries, and mutations with account and trace metadata', async () => {
    const { service, controller } = setup();
    const req = {
      traceId: '0123456789abcdef0123456789abcdef',
    } as RequestWithTrace;

    await controller.getCatalog(ADMIN_ACCOUNT);
    expect(service.getCatalog).toHaveBeenCalledWith(ADMIN_ACCOUNT.accountId);

    await controller.listThreads(ADMIN_ACCOUNT, { limit: 10, offset: 0 });
    expect(service.listThreads).toHaveBeenCalledWith(ADMIN_ACCOUNT.accountId, {
      limit: 10,
      offset: 0,
    });

    await controller.getThread(ADMIN_ACCOUNT, 't-1');
    expect(service.getThread).toHaveBeenCalledWith(
      ADMIN_ACCOUNT.accountId,
      't-1',
    );

    const runBody = {
      prompt: 'hello',
      preferredTool: 'auto' as const,
      aiConsentAccepted: true as const,
    };
    await controller.runPrompt(ADMIN_ACCOUNT, req, runBody);
    expect(service.runPrompt).toHaveBeenCalledWith({
      accountId: ADMIN_ACCOUNT.accountId,
      actorRole: 'ADMIN',
      input: runBody,
      traceId: req.traceId,
    });

    const resumeBody = {
      approved: true,
      aiConsentAccepted: true as const,
      note: 'ok',
    };
    await controller.resumeApproval(
      ADMIN_ACCOUNT,
      {} as RequestWithTrace,
      't-1',
      resumeBody,
    );
    expect(service.resumeApproval).toHaveBeenCalledWith({
      accountId: ADMIN_ACCOUNT.accountId,
      actorRole: 'ADMIN',
      threadId: 't-1',
      input: resumeBody,
      traceId: null,
    });

    await controller.deleteThread(ADMIN_ACCOUNT, req, 't-1');
    expect(service.deleteThread).toHaveBeenCalledWith({
      accountId: ADMIN_ACCOUNT.accountId,
      actorRole: 'ADMIN',
      threadId: 't-1',
      traceId: req.traceId,
    });
  });
});
