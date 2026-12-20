import { createTransport, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(
    smtpUrl: string,
    private readonly from: string,
  ) {
    this.transport = createTransport(smtpUrl);
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.from, ...message });
  }
}

/** Sends nothing: a demo deploy has no mail service. Logs only the subject, never links. */
export class DroppingMailer implements Mailer {
  async send(message: MailMessage): Promise<void> {
    console.warn(`email not sent (no SMTP_URL): ${message.subject}`);
  }
}

/** Keeps messages in memory. Used in tests. */
export class InMemoryMailer implements Mailer {
  readonly messages: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.messages.push(message);
  }

  lastTo(to: string): MailMessage | undefined {
    return this.messages.filter((m) => m.to === to).at(-1);
  }
}
