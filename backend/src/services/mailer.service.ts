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