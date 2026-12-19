import nodemailer, { type Transporter } from 'nodemailer';
import { config, mailMode, type MailMode } from '../config';

export interface MailResult {
  delivered: boolean;
  mode: MailMode;
  error?: string;
}

export function mailDeliveryLabel(): string {
  const mode = mailMode();
  if (mode === 'resend') return 'Resend';
  if (mode === 'smtp') return `SMTP (${config.mail.smtp.host})`;
  return 'not configured';
}

function htmlShell(title: string, intro: string, url: string, action: string, footer: string): string {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#faf9f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b1a18;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e8e5df;border-radius:14px;">
      <tr><td style="padding:32px 32px 8px 32px;">
        <div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#2a6b60;font-weight:600;">AirDrive</div>
        <h1 style="margin:14px 0 0 0;font-size:22px;line-height:1.3;font-weight:600;color:#1b1a18;">${title}</h1>
      </td></tr>
      <tr><td style="padding:12px 32px 0 32px;font-size:15px;line-height:1.6;color:#52504b;">${intro}</td></tr>
      <tr><td style="padding:24px 32px 8px 32px;">
        <a href="${url}" style="display:inline-block;background:#2a6b60;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 20px;border-radius:9px;">${action}</a>
      </td></tr>
      <tr><td style="padding:12px 32px 0 32px;font-size:13px;line-height:1.6;color:#8a8780;word-break:break-all;">
        Or paste this link into your browser:<br /><a href="${url}" style="color:#2a6b60;">${url}</a>
      </td></tr>
      <tr><td style="padding:24px 32px 32px 32px;font-size:13px;line-height:1.6;color:#8a8780;border-top:1px solid #e8e5df;">${footer}</td></tr>
    </table>
  </body>
</html>`;
}

let smtpTransport: Transporter | null = null;

function getSmtpTransport(): Transporter {
  if (!smtpTransport) {
    smtpTransport = nodemailer.createTransport({
      host: config.mail.smtp.host,
      port: config.mail.smtp.port,
      secure: config.mail.smtp.secure,
      auth: config.mail.smtp.user
        ? { user: config.mail.smtp.user, pass: config.mail.smtp.pass }
        : undefined
    });
  }
  return smtpTransport;
}

export async function sendMail(
  to: string,
  subject: string,
  content: { html: string; text: string }
): Promise<MailResult> {
  const mode = mailMode();
  if (mode === 'disabled') {
    return { delivered: false, mode, error: 'No email provider is configured.' };
  }

  try {
    if (mode === 'resend') {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.mail.resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: config.mail.from,
          to: [to],
          subject,
          html: content.html,
          text: content.text
        })
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        return {
          delivered: false,
          mode,
          error: `Resend rejected the message (${response.status}): ${body.slice(0, 200)}`
        };
      }
      return { delivered: true, mode };
    }

    await getSmtpTransport().sendMail({
      from: config.mail.from,
      to,
      subject,
      html: content.html,
      text: content.text
    });
    return { delivered: true, mode };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown mail error';
    console.error('[mail] delivery failed:', message);
    return { delivered: false, mode, error: message };
  }
}

export function verificationEmail(name: string, url: string): { subject: string; html: string; text: string } {
  const subject = 'Verify your AirDrive email address';
  const html = htmlShell(
    'Confirm your email address',
    `Hi ${escapeHtml(name)}, welcome to AirDrive. Confirm this address to finish setting up your private storage.`,
    url,
    'Verify email address',
    'This link expires in 24 hours. If you did not create an AirDrive account you can safely ignore this email.'
  );
  const text = `Hi ${name},\n\nConfirm your AirDrive email address by opening this link:\n${url}\n\nThis link expires in 24 hours.`;
  return { subject, html, text };
}

export function passwordResetEmail(name: string, url: string): { subject: string; html: string; text: string } {
  const subject = 'Reset your AirDrive password';
  const html = htmlShell(
    'Reset your password',
    `Hi ${escapeHtml(name)}, we received a request to reset the password for your AirDrive account.`,
    url,
    'Choose a new password',
    'This link expires in 1 hour. If you did not request a password reset, no action is needed and your password stays unchanged.'
  );
  const text = `Hi ${name},\n\nReset your AirDrive password by opening this link:\n${url}\n\nThis link expires in 1 hour.`;
  return { subject, html, text };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
