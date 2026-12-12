import nodemailer from 'nodemailer';
import { Sender } from '@prisma/client';
import { env } from '../config/env';

export async function sendEmail(sender: Sender, recipient: string, subject: string, body: string) {
  const transporter = nodemailer.createTransport({
    host: env.ETHEREAL_HOST,
    port: env.ETHEREAL_PORT,
    secure: env.ETHEREAL_PORT === 465,
    auth: { user: sender.smtpUser, pass: sender.smtpPass },
  });
  const result = await transporter.sendMail({
    from: sender.name ? `${sender.name} <${sender.email}>` : sender.email,
    to: recipient,
    subject,
    text: body,
  });
  const previewUrl = nodemailer.getTestMessageUrl(result);
  if (previewUrl) console.info(`Ethereal preview: ${previewUrl}`);
  return result;
}