import nodemailer from 'nodemailer';
import { Sender } from '@prisma/client';
import { env } from '../config/env';

type SMTPError = Error & {
  code?: string;
  command?: string;
  responseCode?: number;
  response?: string;
};

export async function sendEmail(sender: Sender, recipient: string, subject: string, body: string) {
  if (env.NODE_ENV === 'production') {
    const apiKey = process.env.EMAIL_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!apiKey) throw new Error('EMAIL_API_KEY is required for production email delivery');
    if (!from) throw new Error('EMAIL_FROM is required for production email delivery');

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: { email: from },
        to: [{ email: recipient }],
        subject,
        textContent: body,
      }),
    });

    if (!response.ok) {
      const details = await response.text();
      throw new Error(`Brevo email delivery failed: HTTP ${response.status}${details ? ` | ${details}` : ''}`);
    }

    return response.json();
  }

  if (env.NODE_ENV !== 'development') {
    throw new Error(`Email delivery is not configured for NODE_ENV=${env.NODE_ENV}`);
  }

  const transporter = nodemailer.createTransport({
    host: env.ETHEREAL_HOST,
    port: env.ETHEREAL_PORT,
    secure: env.ETHEREAL_PORT === 465,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    auth: { user: sender.smtpUser, pass: sender.smtpPass },
  });
  let result;
  try {
    result = await transporter.sendMail({
      from: sender.name ? `${sender.name} <${sender.email}>` : sender.email,
      to: recipient,
      subject,
      text: body,
    });
  } catch (error) {
    const smtpError = error as SMTPError;
    const details = [
      smtpError.code,
      smtpError.command,
      smtpError.responseCode ? `HTTP ${smtpError.responseCode}` : undefined,
      smtpError.response,
      smtpError.message,
    ].filter(Boolean).join(' | ');
    console.error('SMTP send failed', {
      host: env.ETHEREAL_HOST,
      port: env.ETHEREAL_PORT,
      code: smtpError.code,
      command: smtpError.command,
      responseCode: smtpError.responseCode,
      response: smtpError.response,
      message: smtpError.message,
    });
    throw new Error(`SMTP delivery failed: ${details || 'Unknown SMTP error'}`);
  }
  const previewUrl = nodemailer.getTestMessageUrl(result);
  if (previewUrl) console.info(`Ethereal preview: ${previewUrl}`);
  return result;
}