import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { DevkitAgentController } from './devkit-agent.controller';
import { DevkitAgentSecurityService } from './devkit-agent-security.service';
import { DevkitAgentService } from './devkit-agent.service';
import { DevkitLangGraphOrchestrator } from './devkit-langgraph.orchestrator';
import { DevkitLlmFactoryService } from './devkit-llm-factory.service';
import { DevkitRagRepository } from './devkit-rag.repository';
import { DevkitRagService } from './devkit-rag.service';
import { DevkitThreadRepository } from './devkit-thread.repository';
import { LangGraphCheckpointerService } from './langgraph-checkpointer.service';
import { McpDevkitBridgeService } from './mcp-devkit-bridge.service';

@Module({
  imports: [AdminModule],
  controllers: [DevkitAgentController],
  providers: [
    DevkitAgentSecurityService,
    McpDevkitBridgeService,
    LangGraphCheckpointerService,
    DevkitLlmFactoryService,
    DevkitRagRepository,
    DevkitRagService,
    DevkitLangGraphOrchestrator,
    DevkitThreadRepository,
    DevkitAgentService,
  ],
})
export class DevkitAgentModule {}
