import { TestBed } from '@angular/core/testing';
import { GlobalErrorHandler } from './global-error-handler';
import { WebTelemetryService } from './web-telemetry.service';

describe('GlobalErrorHandler', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup() {
    const reportUiCrash = vi.fn(() => Promise.resolve(false));
    TestBed.configureTestingModule({
      providers: [
        GlobalErrorHandler,
        { provide: WebTelemetryService, useValue: { reportUiCrash } },
      ],
    });
    return { handler: TestBed.inject(GlobalErrorHandler), reportUiCrash };
  }

  it('always logs the error to the console, even without telemetry consent', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { handler } = setup();
    const error = new TypeError('Sprite load failed');

    handler.handleError(error);

    expect(consoleError).toHaveBeenCalledWith(error);
  });

  it('logs first and then forwards the error to the crash telemetry', () => {
    const calls: string[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => calls.push('console'));
    const { handler, reportUiCrash } = setup();
    reportUiCrash.mockImplementation(() => {
      calls.push('telemetry');
      return Promise.resolve(true);
    });
    const error = new Error('boom');

    handler.handleError(error);

    expect(reportUiCrash).toHaveBeenCalledWith(error);
    expect(calls).toEqual(['console', 'telemetry']);
  });
});
