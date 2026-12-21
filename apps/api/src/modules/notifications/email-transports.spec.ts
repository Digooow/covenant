import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import * as safeHttp from '../../common/http/safe-outbound-http';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { OutboundEmailMessage } from './email-transport.port';
import { ResendEmailTransport } from './resend-email.transport';
import { SmtpEmailTransport } from './smtp-email.transport';

const SAMPLE_MESSAGE: OutboundEmailMessage = {
  from: 'noreply@covenant.test',
  to: 'player@covenant.test',
  subject: 'Verifique sua conta',
  text: 'Código 123456',
  html: '<p>Código 123456</p>',
};

function makeConfig(
  overrides: Partial<Record<keyof ApiEnvConfig, unknown>>,
): ConfigService<ApiEnvConfig, true> {
  const defaults: Record<string, unknown> = {
    RESEND_API_KEY: 're_test_key ',
    MAIL_TRANSPORT: 'smtp',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: 1025,
    SMTP_SECURE: false,
    SMTP_USER: '',
    SMTP_PASS: '',
  };
  const merged: Readonly<Record<string, unknown>> = {
    ...defaults,
    ...overrides,
  };
  return {
    get: (key: string) => merged[key],
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

describe('Email transports', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('ResendEmailTransport posts sanitized payload with Bearer auth and rejects non-OK status', async () => {
    jest
      .spyOn(safeHttp, 'assertSafeOutboundUrl')
      .mockResolvedValue(new URL('https://api.resend.com/emails'));
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));

    const transport = new ResendEmailTransport(makeConfig({}));
    await expect(transport.send(SAMPLE_MESSAGE)).resolves.toBeUndefined();
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0] ?? [];
    expect(calledUrl).toBe('https://api.resend.com/emails');
    expect(calledInit?.method).toBe('POST');
    expect(calledInit?.redirect).toBe('error');
    expect(new Headers(calledInit?.headers).get('Authorization')).toBe(
      'Bearer re_test_key',
    );

    await expect(transport.send(SAMPLE_MESSAGE)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('SmtpEmailTransport configures timeouts, sends mail, closes on destroy, and fails closed when disabled', async () => {
    const sendMail = jest.fn().mockResolvedValue({});
    const close = jest.fn();
    const createTransportSpy = jest
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({ sendMail, close } as never);

    const enabled = new SmtpEmailTransport(
      makeConfig({ SMTP_USER: ' mailer ', SMTP_PASS: 'secret' }),
    );
    expect(createTransportSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '127.0.0.1',
        port: 1025,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
        auth: { user: 'mailer', pass: 'secret' },
      }),
    );

    await enabled.send(SAMPLE_MESSAGE);
    expect(sendMail).toHaveBeenCalledWith({
      from: SAMPLE_MESSAGE.from,
      to: SAMPLE_MESSAGE.to,
      subject: SAMPLE_MESSAGE.subject,
      text: SAMPLE_MESSAGE.text,
      html: SAMPLE_MESSAGE.html,
    });
    enabled.onModuleDestroy();
    expect(close).toHaveBeenCalledTimes(1);

    const disabled = new SmtpEmailTransport(
      makeConfig({ MAIL_TRANSPORT: 'resend' }),
    );
    await expect(disabled.send(SAMPLE_MESSAGE)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
