import { InjectQueue, Process, Processor } from '@nestjs/bull';
import { Logger, OnModuleInit } from '@nestjs/common';
import { Queue } from 'bull';
import { QUEUES } from 'src/common/constants/constants';
import { UserType } from 'src/modules/user/enums/user.enum';
import { DataSource } from 'typeorm';
import { AUTH_EMAILS } from '../constants/auth-emails';
import { AuthIdentityStatus } from '../enums/auth.enums';
import { AuthIdentityFacade } from '../services/auth-identity.facade';
import { AuthMailerService } from '../services/auth-mailer.service';

export const NGOHUB_DIGEST = {
  JOB_NAME: 'ngohub-registrations-digest',
  JOB_ID: 'ngohub-registrations-digest',
  CRON: '0 7 * * *', // every day at 07:00 UTC (09:00 or 10:00 in Romania)
};

export interface NgoHubDigestResult {
  organizations: number;
  recipients: number;
}

// Decision of 14 December 2026: the super admins are not emailed at each NGO Hub registration, but once a
// day, one email listing the NGOs registered through NGO Hub since the last one. They are validated at
// once (NGO Hub vouches for them); the email is for the super admins to know. Each organization is
// listed once: the digest marks what it sent, so a day it did not run is caught up the next.
@Processor(QUEUES.AUTH_MAINTENANCE)
export class NgoHubDigestProcessor implements OnModuleInit {
  private readonly logger = new Logger(NgoHubDigestProcessor.name);

  constructor(
    @InjectQueue(QUEUES.AUTH_MAINTENANCE)
    private readonly queue: Queue,
    private readonly authIdentityFacade: AuthIdentityFacade,
    private readonly authMailer: AuthMailerService,
    private readonly dataSource: DataSource,
  ) {}

  // A repeatable job is keyed by its name, id and cron, so registering it on every boot keeps one schedule.
  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    await this.queue.add(
      NGOHUB_DIGEST.JOB_NAME,
      {},
      {
        jobId: NGOHUB_DIGEST.JOB_ID,
        repeat: { cron: NGOHUB_DIGEST.CRON },
        removeOnComplete: 10,
        removeOnFail: 50,
      },
    );
  }

  @Process(NGOHUB_DIGEST.JOB_NAME)
  public async process(): Promise<NgoHubDigestResult> {
    return this.run();
  }

  public async run(now = new Date()): Promise<NgoHubDigestResult> {
    const organizations: { id: string; name: string; taxId: string }[] =
      await this.dataSource.query(
        `SELECT id, name, tax_id AS "taxId" FROM organization
          WHERE ngohub_registered_at IS NOT NULL AND ngohub_registered_at <= $1
            AND ngohub_digest_sent_at IS NULL AND deleted_on IS NULL
          ORDER BY ngohub_registered_at`,
        [now],
      );
    if (!organizations.length) return { organizations: 0, recipients: 0 };

    const recipients = (await this.authIdentityFacade.findSuperAdmins())
      .filter((superAdmin) => superAdmin.status === AuthIdentityStatus.ACTIVE)
      .map((superAdmin) => superAdmin.email);
    if (!recipients.length) {
      // Kept for the day a super admin exists: nothing is marked as sent.
      this.logger.warn(
        `NGO Hub digest: ${organizations.length} registrations, no active super admin to tell`,
      );
      return { organizations: organizations.length, recipients: 0 };
    }

    // Marked first: an email queue that fails must not list them again every day (the log has them).
    await this.dataSource.query(
      `UPDATE organization SET ngohub_digest_sent_at = $1 WHERE id = ANY($2)`,
      [now, organizations.map((organization) => organization.id)],
    );
    try {
      await this.authMailer.sendToEach(
        recipients,
        UserType.ADMIN,
        AUTH_EMAILS.ngohubRegistrationsDigest(
          organizations,
          this.authMailer.organizationsListUrl(),
        ),
      );
    } catch (error) {
      this.logger.error(
        `NGO Hub digest: could not email the super admins about ${organizations
          .map((organization) => organization.id)
          .join(', ')}: ${error}`,
      );
    }
    this.logger.log(
      `NGO Hub digest: ${organizations.length} registrations, ${recipients.length} super admins`,
    );
    return {
      organizations: organizations.length,
      recipients: recipients.length,
    };
  }
}
