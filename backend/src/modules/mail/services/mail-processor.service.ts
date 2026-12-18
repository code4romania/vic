import { ISendMailOptions, MailerService } from '@nestjs-modules/mailer';
import { OnQueueFailed, Process, Processor } from '@nestjs/bull';
import * as Sentry from '@sentry/nestjs';
import { Job } from 'bull';
import { QUEUES } from 'src/common/constants/constants';

@Processor(QUEUES.MAILS)
export class MailProcessor {
  constructor(private readonly mailerService: MailerService) {}

  @Process()
  public async processor(job: Job<ISendMailOptions>): Promise<unknown> {
    const mailOptions = job.data;
    return this.mailerService.sendMail(mailOptions);
  }

  // A login code or link that is not sent locks someone out: report every failed attempt to Sentry
  // (without the recipient). A no-op when Sentry is not initialized.
  @OnQueueFailed()
  public onFailed(job: Job<ISendMailOptions>, error: Error): void {
    Sentry.captureException(error, {
      tags: { queue: QUEUES.MAILS },
      extra: { jobId: job.id, attemptsMade: job.attemptsMade },
    });
  }
}
