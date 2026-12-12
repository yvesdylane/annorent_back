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

describe('EmailService notifications', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('without a provider, logs the subject but never the content', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('NODE_ENV', 'development');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await new EmailService().sendNotification('awa@demo.cm', 'New inquiry', 'My phone is 690000000');
    expect(log.mock.calls[0][0]).toContain('New inquiry');
    expect(log.mock.calls[0][0]).not.toContain('690000000');
  });

  it('sends plain text with a provider, and never throws', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const service = new EmailService();
    const send = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('down'));
    (service as any).resend = { emails: { send } };
    await service.sendNotification('awa@demo.cm', 'New inquiry', 'Hello');
    expect(send.mock.calls[0][0]).toMatchObject({ to: 'awa@demo.cm', subject: 'New inquiry', text: 'Hello' });
    await expect(service.sendNotification('awa@demo.cm', 'Again', 'Hi')).resolves.toBeUndefined();
    await expect(service.sendNotification(undefined, 'Nobody', 'Hi')).resolves.toBeUndefined();
  });
});
