import { EmailService } from './emailService.js';

describe('EmailService password reset link', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("links to the web app's /reset-password page", async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('APP_URL', 'https://annorent.example/');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await new EmailService().sendPasswordResetEmail('marie@demo.cm', 'a b');
    expect(log.mock.calls[0][0]).toContain('https://annorent.example/reset-password?token=a%20b');
  });

  it('emails that link when an email provider is set', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('APP_URL', 'https://annorent.example');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const service = new EmailService();
    const send = vi.fn().mockResolvedValue({});
    (service as any).resend = { emails: { send } };
    await service.sendPasswordResetEmail('marie@demo.cm', 'tok');
    expect(send.mock.calls[0][0].html).toContain('href="https://annorent.example/reset-password?token=tok"');
  });

  it('never logs the link in production', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('NODE_ENV', 'production');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await new EmailService().sendPasswordResetEmail('marie@demo.cm', 'secret-token');
    expect([...log.mock.calls, ...error.mock.calls].flat().join(' ')).not.toContain('secret-token');
  });
});
