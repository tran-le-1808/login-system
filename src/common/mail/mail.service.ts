import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

/**
 * Gửi mail qua SMTP. Cần các biến môi trường:
 *   SMTP_HOST, SMTP_PORT (mặc định 587), SMTP_USER, SMTP_PASS, MAIL_FROM
 * Ví dụ Gmail: SMTP_HOST=smtp.gmail.com, SMTP_USER=<gmail>, SMTP_PASS=<App Password 16 ký tự>
 * Nếu chưa cấu hình SMTP: không gửi, chỉ in nội dung ra log (tiện khi chạy dev).
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | null;
  private readonly from: string;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    const user = config.get<string>('SMTP_USER');
    const pass = config.get<string>('SMTP_PASS');
    const port = Number(config.get<string>('SMTP_PORT') ?? 587);
    this.from = config.get<string>('MAIL_FROM') ?? user ?? 'no-reply@chatzone';
    this.transporter =
      host && user && pass
        ? nodemailer.createTransport({
            host,
            port,
            secure: port === 465,
            auth: { user, pass },
          })
        : null;
    if (!this.transporter) {
      this.logger.warn('SMTP chưa cấu hình — mail sẽ chỉ được in ra log');
    }
  }

  get enabled() {
    return !!this.transporter;
  }

  async send(to: string, subject: string, html: string, text: string) {
    if (!this.transporter) {
      this.logger.log(`[MAIL → ${to}] ${subject}\n${text}`);
      return;
    }
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject,
      html,
      text,
    });
  }
}
