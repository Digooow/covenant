import { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { MemorySaver } from '@langchain/langgraph';
import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DevkitAgentCheckpointerMode } from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';

@Injectable()
export class LangGraphCheckpointerService implements OnModuleDestroy {
  private readonly mode: DevkitAgentCheckpointerMode;
  private readonly autoSetup: boolean;
  private readonly connectionString: string;
  private readonly memorySaver = new MemorySaver();
  private postgresSaver: PostgresSaver | null = null;
  private setupPromise: Promise<PostgresSaver> | null = null;

  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    private readonly logger: StructuredLoggerService,
  ) {
    const configured = config.get('LANGGRAPH_CHECKPOINTER', { infer: true });
    const nodeEnv = config.get('NODE_ENV', { infer: true });
    const autoSetupCfg = config.get('LANGGRAPH_AUTO_SETUP', { infer: true });
    this.autoSetup =
      autoSetupCfg === 'auto'
        ? nodeEnv !== 'production'
        : autoSetupCfg === 'true';
    if (configured === 'auto') {
      this.mode = nodeEnv === 'test' ? 'memory' : 'postgres';
    } else {
      this.mode = configured;
    }

    const unpooled = config
      .get('DATABASE_URL_UNPOOLED', { infer: true })
      .trim();
    const pooled = config.get('DATABASE_URL', { infer: true }).trim();
    this.connectionString = unpooled || pooled;
  }

  getEffectiveMode(): DevkitAgentCheckpointerMode {
    return this.mode;
  }

  async getCheckpointer(): Promise<BaseCheckpointSaver> {
    if (this.mode === 'memory') {
      return this.memorySaver;
    }
    return this.ensurePostgresSaver();
  }

  async deleteThreadCheckpoints(threadId: string): Promise<void> {
    if (this.mode === 'memory') {
      await this.memorySaver.deleteThread(threadId).catch(() => undefined);
      return;
    }
    try {
      const saver = await this.ensurePostgresSaver();
      await saver.deleteThread(threadId);
    } catch {
      this.logger.warn(
        { event: 'langgraph.checkpointer.delete_thread_skipped', threadId },
        'LangGraphCheckpointerService',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.postgresSaver) {
      await this.postgresSaver.end().catch(() => undefined);
      this.postgresSaver = null;
      this.setupPromise = null;
    }
  }

  private ensurePostgresSaver(): Promise<PostgresSaver> {
    this.setupPromise ??= this.initializePostgresSaver().catch((err) => {
      this.setupPromise = null;
      throw err;
    });
    return this.setupPromise;
  }

  private async initializePostgresSaver(): Promise<PostgresSaver> {
    const saver = PostgresSaver.fromConnString(this.connectionString, {
      schema: 'public',
    });
    if (this.autoSetup) await saver.setup();
    this.postgresSaver = saver;
    this.logger.log(
      {
        event: 'langgraph.checkpointer.postgres_ready',
        schema: 'public',
        autoSetup: this.autoSetup,
      },
      'LangGraphCheckpointerService',
    );
    return saver;
  }
}
