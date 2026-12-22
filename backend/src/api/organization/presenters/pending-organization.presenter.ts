import { ApiProperty } from '@nestjs/swagger';
import { Expose } from 'class-transformer';
import {
  AnafCheck,
  AnafNameMatch,
  isAnafActive,
  matchOrganizationName,
} from 'src/modules/organization/anaf';
import { PendingOrganization } from 'src/usecases/organization/list-pending-validation.usecase';

// What ANAF says about the CUI, and how it compares with what the NGO typed.
export class PendingOrganizationAnafPresenter {
  constructor(check: AnafCheck, enteredName: string) {
    this.checkedAt = check.checkedAt;
    this.found = check.found;
    this.name = check.name ?? null;
    this.address = check.address ?? null;
    this.county = check.county ?? null;
    this.registrationStatus = check.registrationStatus ?? null;
    this.legalForm = check.legalForm ?? null;
    this.deregisteredOn = check.deregisteredOn ?? null;
    this.inactive = !!check.inactive;
    this.active = isAnafActive(check);
    this.nameMatch = check.name
      ? matchOrganizationName(enteredName, check.name)
      : null;
  }

  @Expose() @ApiProperty() checkedAt: string;
  @Expose()
  @ApiProperty({ description: 'false: no taxpayer with this CUI' })
  found: boolean;
  @Expose() @ApiProperty({ nullable: true }) name: string;
  @Expose() @ApiProperty({ nullable: true }) address: string;
  @Expose() @ApiProperty({ nullable: true }) county: string;
  @Expose() @ApiProperty({ nullable: true }) registrationStatus: string;
  @Expose() @ApiProperty({ nullable: true }) legalForm: string;
  @Expose() @ApiProperty({ nullable: true }) deregisteredOn: string;
  @Expose() @ApiProperty() inactive: boolean;
  @Expose()
  @ApiProperty({ description: 'Registered, not deregistered, not inactive' })
  active: boolean;
  @Expose()
  @ApiProperty({ enum: ['match', 'partial', 'mismatch'], nullable: true })
  nameMatch: AnafNameMatch;
}

export class PendingOrganizationAdminPresenter {
  constructor(admin: {
    id: string;
    name: string;
    email: string;
    phone: string;
  }) {
    this.id = admin.id;
    this.name = admin.name;
    this.email = admin.email;
    this.phone = admin.phone;
  }

  @Expose() @ApiProperty() id: string;
  @Expose() @ApiProperty() name: string;
  @Expose() @ApiProperty() email: string;
  @Expose() @ApiProperty() phone: string;
}

// The super admin's review page: everything the NGO sent; the CUI is what gets checked.
export class PendingOrganizationPresenter {
  constructor(organization: PendingOrganization) {
    this.id = organization.id;
    this.name = organization.name;
    this.taxId = organization.taxId;
    this.email = organization.email;
    this.phone = organization.phone;
    this.address = organization.address;
    this.description = organization.description;
    this.website = organization.website;
    this.logo = organization.logo;
    this.registeredOn = organization.createdOn;
    this.firstAdmin = organization.firstAdmin
      ? new PendingOrganizationAdminPresenter(organization.firstAdmin)
      : null;
    this.anaf = organization.anafCheck
      ? new PendingOrganizationAnafPresenter(
          organization.anafCheck,
          organization.name,
        )
      : null;
  }

  @Expose() @ApiProperty() id: string;
  @Expose() @ApiProperty() name: string;
  @Expose() @ApiProperty({ description: 'CUI' }) taxId: string;
  @Expose() @ApiProperty() email: string;
  @Expose() @ApiProperty() phone: string;
  @Expose() @ApiProperty({ nullable: true }) address: string;
  @Expose() @ApiProperty({ nullable: true }) description: string;
  @Expose() @ApiProperty({ nullable: true }) website: string;
  @Expose() @ApiProperty({ nullable: true }) logo: string;

  @Expose() @ApiProperty() registeredOn: Date;

  @Expose()
  @ApiProperty({ type: PendingOrganizationAdminPresenter })
  firstAdmin: PendingOrganizationAdminPresenter;

  @Expose()
  @ApiProperty({
    type: PendingOrganizationAnafPresenter,
    nullable: true,
    description: 'null: ANAF has not answered yet',
  })
  anaf: PendingOrganizationAnafPresenter;
}
