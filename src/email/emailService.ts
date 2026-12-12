import { Injectable } from '@nestjs/common';
import { Resend } from 'resend';

@Injectable()
export class EmailService {
  private resend: Resend | null = null;

  constructor() {
    const key = process.env.RESEND_API_KEY;
    if (key) {
      this.resend = new Resend(key);
    }
  }

  async sendPasswordResetEmail(email: string, resetToken: string): Promise<void> {
    const baseUrl = process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:3000';
    const resetUrl = `${baseUrl.replace(/\/+$/, '')}/reset-password?token=${encodeURIComponent(resetToken)}`;
    const from = process.env.EMAIL_FROM || 'onboarding@resend.dev';

    // Without email, the link is printed for local development only: it lets anyone reset the account.
    const logLink = (why: string) => {
      if (process.env.NODE_ENV === 'production') console.error(`[EmailService] ${why}: no reset link sent to ${email}`);
      else console.log(`[EmailService] ${why}; password reset link for ${email}: ${resetUrl}`);
    };

    if (!this.resend) {
      logLink('No email provider configured');
      return;
    }

    try {
      await this.resend.emails.send({
        from,
        to: email,
        subject: 'Reset your password',
        html: `<p>You requested a password reset.</p><p><a href="${resetUrl}">Reset your password</a></p><p>This link expires in 1 hour.</p><p>If you didn't request this, you can ignore this email.</p>`,
      });
      console.log(`[EmailService] Password reset email sent to ${email}`);
    } catch (err) {
      console.error('[EmailService] Failed to send password reset email:', err);
      logLink('Sending failed');
    }
  }

  /**
   * A short plain-text notification (new inquiry, reply). Best-effort: never
   * throws. Without an email provider nothing is sent and only the subject is
   * logged (never the content: it can be personal).
   */
  async sendNotification(to: string | undefined, subject: string, text: string): Promise<void> {
    if (!to) return;
    if (!this.resend) {
      if (process.env.NODE_ENV !== 'production') console.log(`[EmailService] No email provider configured; not sent to ${to}: "${subject}"`);
      return;
    }
    try {
      await this.resend.emails.send({ from: process.env.EMAIL_FROM || 'onboarding@resend.dev', to, subject, text });
    } catch (err) {
      console.error(`[EmailService] Failed to send "${subject}":`, err);
    }
  }
}
