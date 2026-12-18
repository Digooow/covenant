import { Module } from '@nestjs/common';
import { ClientTelemetryController } from './client-telemetry.controller';
import { SystemController } from './system.controller';
import { TelemetryIngestionService } from './telemetry-ingestion.service';

@Module({
  controllers: [SystemController, ClientTelemetryController],
  providers: [TelemetryIngestionService],
})
export class SystemModule {}
