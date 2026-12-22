import { BaseEntity } from 'src/infrastructure/base/base-entity';
import { EventEntity } from 'src/modules/event/entities/event.entity';
import { UserEntity } from 'src/modules/user/entities/user.entity';
import { VolunteerEntity } from 'src/modules/volunteer/entities/volunteer.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { OrganizationStatus } from '../enums/organization-status.enum';
import { AnafCheck } from '../anaf';

@Entity({ name: 'organization' })
@Index('organization_tax_id_unique', ['taxId'], {
  unique: true,
  where: '"tax_id" IS NOT NULL AND "deleted_on" IS NULL',
})
@Index('organization_ngohub_organization_id_unique', ['ngohubOrganizationId'], {
  unique: true,
  where: '"ngohub_organization_id" IS NOT NULL AND "deleted_on" IS NULL',
})
export class OrganizationEntity extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text', unique: true, name: 'name' })
  name: string;

  @Column({ type: 'text', unique: true, name: 'email' })
  email: string;

  @Column({ type: 'text', unique: true, name: 'phone' })
  phone: string;

  @Column({ type: 'text', name: 'address', nullable: true })
  address: string;

  @Column({ type: 'text', name: 'activity_area', nullable: true })
  activityArea: string;

  @Column({ type: 'text', name: 'description', nullable: true })
  description: string;

  @Column({ type: 'text', name: 'logo', nullable: true })
  logo: string;

  // Defaults to active so every existing NGO keeps working without a data fix.
  @Column({
    type: 'varchar',
    name: 'status',
    enum: OrganizationStatus,
    default: OrganizationStatus.ACTIVE,
  })
  status: OrganizationStatus;

  @Column({ type: 'timestamptz', name: 'validated_at', nullable: true })
  validatedAt: Date;

  @Column({ type: 'uuid', name: 'validated_by', nullable: true })
  validatedById: string;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'validated_by' })
  validatedBy: UserEntity;

  @Column({ type: 'text', name: 'tax_id', nullable: true })
  taxId: string;

  @Column({ type: 'text', name: 'website', nullable: true })
  website: string;

  // #510: when the first admin ticked the self-declaration at registration
  @Column({ type: 'timestamptz', name: 'self_declared_at', nullable: true })
  selfDeclaredAt: Date;

  @Column({ type: 'timestamptz', name: 'suspended_at', nullable: true })
  suspendedAt: Date;

  // The organization's id in NGO Hub, set when it registers or links through NGO Hub
  @Column({ type: 'integer', name: 'ngohub_organization_id', nullable: true })
  ngohubOrganizationId: number;

  // When it registered through NGO Hub (not set when linked later): the super admins' daily digest
  @Column({ type: 'timestamptz', name: 'ngohub_registered_at', nullable: true })
  ngohubRegisteredAt: Date;

  // When the super admins' digest listed it
  @Column({
    type: 'timestamptz',
    name: 'ngohub_digest_sent_at',
    nullable: true,
  })
  ngohubDigestSentAt: Date;

  // What ANAF said about the CUI when the NGO registered (or when the validation page was opened, if
  // ANAF did not answer then). NULL: not checked yet.
  @Column({ type: 'jsonb', name: 'anaf_check', nullable: true })
  anafCheck: AnafCheck | null;

  @OneToMany(() => VolunteerEntity, (volunteer) => volunteer.organization)
  volunteers: VolunteerEntity[];

  @OneToMany(() => EventEntity, (event) => event.organization)
  events: EventEntity[];
}
