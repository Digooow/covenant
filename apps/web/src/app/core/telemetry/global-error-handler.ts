import { ErrorHandler, Injectable, inject } from '@angular/core';
import { WebTelemetryService } from './web-telemetry.service';

@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  private readonly telemetry = inject(WebTelemetryService);

  handleError(error: unknown): void {
    // Sem este log o erro some: o ErrorHandler padrão do Angular é substituído por este.
    console.error(error);
    void this.telemetry.reportUiCrash(error);
  }
}
