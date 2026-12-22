import { MigrationInterface, QueryRunner } from 'typeorm';

// What ANAF's public register says about an NGO's CUI (official name, address, county, registration
// status, legal form, when it was checked), shown to the super admin validating the NGO (22 December 2026).
export class OrganizationAnafCheck1794490000000 implements MigrationInterface {
  name = 'OrganizationAnafCheck1794490000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization" ADD "anaf_check" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization" DROP COLUMN "anaf_check"`,
    );
  }
}
