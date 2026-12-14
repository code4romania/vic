import { MigrationInterface, QueryRunner } from 'typeorm';

// Super admins get one email a day listing the NGOs registered through NGO Hub (decision of
// 14 December 2026). An organization linked to NGO Hub later (by login or ngohub:link-orgs) also has an
// NGO Hub id, so the registration itself is marked; the digest marks what it sent, so a day it does not
// run is caught up the next, and nothing is listed twice.
export class NgoHubRegisteredAt1794480000000 implements MigrationInterface {
  name = 'NgoHubRegisteredAt1794480000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization" ADD "ngohub_registered_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization" ADD "ngohub_digest_sent_at" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization" DROP COLUMN "ngohub_digest_sent_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization" DROP COLUMN "ngohub_registered_at"`,
    );
  }
}
