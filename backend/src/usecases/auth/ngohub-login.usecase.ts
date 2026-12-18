import { Inject, Injectable, Logger } from '@nestjs/common';
import { IUseCaseService } from 'src/common/interfaces/use-case-service.interface';
import { isUniqueViolation } from 'src/infrastructure/filters/exception.filter';
import { ActionsArchiveFacade } from 'src/modules/actions-archive/actions-archive.facade';
import { TrackedEventName } from 'src/modules/actions-archive/enums/action-resource-types.enum';
import { AUTH_EMAILS } from 'src/modules/auth/constants/auth-emails';
import {
  AuthIdentityStatus,
  AuthProvider,
  AuthRealm,
  AuthTokenForm,
  AuthTokenType,
} from 'src/modules/auth/enums/auth.enums';
import {
  AuthException,
  AuthExceptionCodes,
} from 'src/modules/auth/exceptions/exceptions';
import { IAuthIdentityProviderModel } from 'src/modules/auth/models/auth-identity-provider.model';
import { IAuthIdentityModel } from 'src/modules/auth/models/auth-identity.model';
import { AuthIdentityFacade } from 'src/modules/auth/services/auth-identity.facade';
import { AuthMailerService } from 'src/modules/auth/services/auth-mailer.service';
import {
  NgoHubCallbackInput,
  NgoHubOidcService,
} from 'src/modules/auth/services/ngohub/ngohub-oidc.service';
import { NgoHubTicketService } from 'src/modules/auth/services/ngohub/ngohub-ticket.service';
import {
  NgoHubOrganizationClaim,
  NgoHubProfile,
} from 'src/modules/auth/services/ngohub/ngohub.types';
import { OneTimeTokenService } from 'src/modules/auth/services/one-time-token.service';
import { SessionClient } from 'src/modules/auth/services/session.service';
import { normalizeCui } from 'src/modules/organization/cui';
import { OrganizationStatus } from 'src/modules/organization/enums/organization-status.enum';
import { IOrganizationModel } from 'src/modules/organization/models/organization.model';
import { OrganizationFacadeService } from 'src/modules/organization/services/organization.facade';
import { UserType } from 'src/modules/user/enums/user.enum';
import { UserFacadeService } from 'src/modules/user/services/user-facade.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from 'src/infrastructure/providers/redis/redis-provider.module';
import { DataSource, EntityManager } from 'typeorm';
import { WebLoginResult } from './auth-results';
import { WebSessionHelper } from './web-session.helper';

// What the registration form starts from when NGO Hub's organization is new to VIC (issue 04). The CUI,
// the organization's name and the admin's email are locked: the registration takes them from the ticket.
export interface NgoHubRegistrationPrefill {
  organization: {
    name: string;
    taxId: string;
    email: string;
    phone: string;
    address: string;
    description: string;
    website: string;
    logoUrl: string | null;
  };
  admin: { email: string; firstName: string; lastName: string };
}

export type NgoHubLoginResult =
  | { kind: 'session'; login: WebLoginResult }
  | {
      kind: 'register';
      ticket: string;
      prefill: NgoHubRegistrationPrefill;
    };

// Login with NGO Hub (OIDC) on the web, for NGO admins. NGO Hub only says who the person is and which
// organization they belong to; VIC decides what they get (NGO Hub plan, decision 5):
//  - a VIC login already linked to this NGO Hub account, or found by the verified email and of the same
//    organization (NGO Hub id, else exact CUI): logged in, linked, a pending login becomes active;
//  - no VIC login, an organization VIC knows (NGO Hub id, else exact CUI): an NGO Hub admin joins as an
//    admin (decision 4), the other admins get an "it was not us" link and the history records it; an
//    employee is told to ask for an invite (AUTH_017) and nothing is created. An organization a super
//    admin has not validated yet (or whose email is unconfirmed) is not joined: AUTH_021, and the super
//    admins are told (V16/V17);
//  - an NGO Hub admin logging in to their own confirmed, unvalidated NGO validates it (V5), as an NGO
//    registered from NGO Hub is;
//  - no VIC login, an organization VIC does not know: an admin gets a registration ticket (issue 04).
// A volunteer's app login with the same email does not matter: only web logins are looked at.
@Injectable()
export class NgoHubLoginUseCase implements IUseCaseService<NgoHubLoginResult> {
  private readonly logger = new Logger(NgoHubLoginUseCase.name);

  constructor(
    private readonly ngohub: NgoHubOidcService,
    private readonly tickets: NgoHubTicketService,
    private readonly authIdentityFacade: AuthIdentityFacade,
    private readonly userFacade: UserFacadeService,
    private readonly organizationFacade: OrganizationFacadeService,
    private readonly oneTimeTokenService: OneTimeTokenService,
    private readonly authMailer: AuthMailerService,
    private readonly actionsArchiveFacade: ActionsArchiveFacade,
    private readonly webSession: WebSessionHelper,
    private readonly dataSource: DataSource,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async execute(
    input: NgoHubCallbackInput,
    client: SessionClient = {},
  ): Promise<NgoHubLoginResult> {
    const profile = await this.ngohub.callback(input);
    if (!profile.email || !profile.emailVerified) {
      throw new AuthException(AuthExceptionCodes.AUTH_013);
    }
    const claim = profile.organization;
    if (!claim?.id) {
      this.logger.warn(`NGO Hub user ${profile.subject} has no organization`);
      throw new AuthException(AuthExceptionCodes.AUTH_019);
    }
    const taxId = normalizeCui(String(claim.cui ?? '')) || null;

    const linked = await this.authIdentityFacade.findProviderLink(
      AuthProvider.NGOHUB,
      profile.subject,
    );
    let identity = linked
      ? await this.authIdentityFacade.findIdentity({ id: linked.identityId })
      : null;
    // V9: the login found by the email is linked to another NGO Hub account. The same verified email
    // from the same organization (checked in loginExisting) is the same person re-created in NGO Hub
    // (deleted and invited again: a new sub). VIC's own emailed link would let them in anyway, so the
    // link moves to the new account instead of locking them out of the NGO Hub button.
    let previousLink: IAuthIdentityProviderModel | null = null;
    if (!identity) {
      identity = await this.authIdentityFacade.findIdentity({
        realm: AuthRealm.WEB,
        email: profile.email,
      });
      if (identity) {
        const other = await this.authIdentityFacade.findProviderLinkOf(
          identity.id,
          AuthProvider.NGOHUB,
        );
        if (other && other.subject !== profile.subject) previousLink = other;
      }
    }

    if (identity) {
      const login = await this.loginExisting(
        identity,
        profile,
        taxId,
        !linked,
        client,
        previousLink,
      );
      return { kind: 'session', login };
    }

    if (claim.role !== 'admin') {
      throw new AuthException(AuthExceptionCodes.AUTH_017);
    }

    const organization = await this.organizationFacade.findForNgoHub(
      claim.id,
      taxId,
    );
    if (organization) {
      const login = await this.joinAsAdmin(
        organization,
        profile,
        taxId,
        client,
      );
      return { kind: 'session', login };
    }

    const ticket = await this.tickets.issue(profile, input.flowCookie);
    return { kind: 'register', ticket, prefill: ngohubPrefill(profile) };
  }

  private async loginExisting(
    identity: IAuthIdentityModel,
    profile: NgoHubProfile,
    taxId: string,
    link: boolean,
    client: SessionClient,
    previousLink: IAuthIdentityProviderModel | null = null,
  ): Promise<WebLoginResult> {
    if (identity.realm !== AuthRealm.WEB) {
      throw new AuthException(AuthExceptionCodes.AUTH_016);
    }
    if (identity.status === AuthIdentityStatus.DISABLED) {
      throw new AuthException(AuthExceptionCodes.AUTH_004);
    }
    // Checked before the lookup: TypeORM drops an undefined where key and would return the first admin.
    const admin = identity.userId
      ? await this.userFacade.findAdminUser({ id: identity.userId })
      : null;
    const organization = admin?.organizationId
      ? await this.organizationFacade.findOrganization({
          id: admin.organizationId,
        })
      : null;
    if (!organization) {
      throw new AuthException(AuthExceptionCodes.AUTH_016);
    }
    // V2: an older NGO with neither a CUI nor an NGO Hub id cannot be matched. Its own admin (this login,
    // found by the email NGO Hub verified) takes NGO Hub's CUI for it, when the NGO's name or contact email
    // is also NGO Hub's (one person may run two NGOs) and no other VIC NGO has that CUI.
    const adoptCui =
      !sameOrganization(organization, profile.organization, taxId) &&
      canAdoptCui(organization, profile.organization, taxId) &&
      !(
        await this.organizationFacade.findConflicts(
          { name: null, email: null, phone: null, taxId },
          organization.id,
        )
      ).length;
    if (
      !adoptCui &&
      !sameOrganization(organization, profile.organization, taxId)
    ) {
      throw new AuthException(AuthExceptionCodes.AUTH_016);
    }
    // A registration whose email was never confirmed is finished by its emailed link only.
    if (organization.status === OrganizationStatus.PENDING) {
      throw new AuthException(AuthExceptionCodes.AUTH_003);
    }
    // Refused before anything is written: a suspended NGO's login is neither activated nor linked.
    if (organization.status === OrganizationStatus.SUSPENDED) {
      throw new AuthException(AuthExceptionCodes.AUTH_004);
    }
    // V5: NGO Hub vouches that this admin runs this NGO, as when an NGO registers from NGO Hub
    // (validated at once): a confirmed NGO still waiting for a super admin is validated now.
    const validate = mustValidate(organization, profile.organization);

    const updated = await this.dataSource
      .transaction(async (manager) => {
        const current = await this.authIdentityFacade.updateIdentity(
          identity.id,
          {
            emailVerifiedAt: identity.emailVerifiedAt ?? new Date(),
            ...(identity.status === AuthIdentityStatus.PENDING
              ? { status: AuthIdentityStatus.ACTIVE }
              : {}),
          },
          manager,
        );
        if (link && previousLink) {
          await this.authIdentityFacade.replaceProviderSubject(
            previousLink.id,
            profile.subject,
            profile.email,
            manager,
          );
        } else if (link) {
          await this.authIdentityFacade.linkProvider(
            {
              identityId: identity.id,
              provider: AuthProvider.NGOHUB,
              subject: profile.subject,
              emailAtLink: profile.email,
            },
            manager,
          );
        }
        if (adoptCui || validate) {
          await this.organizationFacade.updateOrganization(
            organization.id,
            {
              ...(adoptCui ? { taxId } : {}),
              ...(validate ? { validatedAt: new Date() } : {}),
            },
            manager,
          );
        }
        await this.linkOrganization(
          organization,
          profile.organization,
          manager,
        );
        return current;
      })
      .catch((error) => this.uniqueToAuthError(error));

    if (adoptCui) {
      this.logger.log(
        `Organization ${organization.id} took CUI ${taxId} from NGO Hub organization ${profile.organization.id} (login ${identity.id})`,
      );
    }
    if (validate) await this.announceValidated(organization, profile);
    // Q16: no longer an admin in NGO Hub. VIC keeps the role; the NGO's admins are told (once a day).
    if (profile.organization.role !== 'admin') {
      await this.reportDemoted(organization, updated, profile);
    }
    if (link && previousLink) {
      this.logger.warn(
        `VIC login ${identity.id} moved from NGO Hub user ${previousLink.subject} to ${profile.subject} (same email and organization)`,
      );
    }
    return this.webSession.start(updated, client);
  }

  private async joinAsAdmin(
    organization: IOrganizationModel,
    profile: NgoHubProfile,
    taxId: string,
    client: SessionClient,
  ): Promise<WebLoginResult> {
    if (organization.status === OrganizationStatus.SUSPENDED) {
      throw new AuthException(AuthExceptionCodes.AUTH_004);
    }
    // An admin profile without a web login (e.g. never migrated) is taken over only in its own organization.
    const existingAdmin = await this.userFacade.findAdminUser({
      email: profile.email,
    });
    if (existingAdmin && existingAdmin.organizationId !== organization.id) {
      throw new AuthException(AuthExceptionCodes.AUTH_016);
    }
    // V16/V17: anyone can register an NGO with a CUI; until a super admin validates it, that registration
    // proves nothing. The NGO Hub admin is not added to it (it may be a stranger's), and not blocked with
    // someone else's "confirm your email": refused with AUTH_021, and the super admins are told to check.
    // Their own profile in that NGO (never migrated) is theirs: a pending one still needs its email link.
    const unvalidated =
      organization.status === OrganizationStatus.PENDING ||
      !organization.validatedAt;
    if (unvalidated && !existingAdmin) {
      await this.reportBlocked(organization, profile);
      throw new AuthException(AuthExceptionCodes.AUTH_021);
    }
    if (organization.status === OrganizationStatus.PENDING) {
      throw new AuthException(AuthExceptionCodes.AUTH_003);
    }
    const validate = mustValidate(organization, profile.organization);

    const { admin, identity, revokeSecret } = await this.dataSource
      .transaction(async (manager) => {
        // One change to an NGO's team at a time, like the Team page.
        await manager.query(
          `SELECT id FROM organization WHERE id = $1 FOR UPDATE`,
          [organization.id],
        );
        const admin =
          existingAdmin ??
          (await this.userFacade.createAdmin(
            {
              name: profile.name?.trim() || profile.email,
              email: profile.email,
              // NGO Hub's, when VIC asks for it (NGOHUB_REQUEST_PHONE)
              phone: profile.phone ?? null,
              organizationId: organization.id,
              language: null,
            },
            manager,
          ));
        const identity = await this.authIdentityFacade.createIdentity(
          {
            realm: AuthRealm.WEB,
            email: profile.email,
            status: AuthIdentityStatus.ACTIVE,
            emailVerifiedAt: new Date(),
            userId: admin.id,
          },
          manager,
        );
        await this.authIdentityFacade.linkProvider(
          {
            identityId: identity.id,
            provider: AuthProvider.NGOHUB,
            subject: profile.subject,
            emailAtLink: profile.email,
          },
          manager,
        );
        if (validate) {
          await this.organizationFacade.updateOrganization(
            organization.id,
            { validatedAt: new Date() },
            manager,
          );
        }
        await this.linkOrganization(
          organization,
          profile.organization,
          manager,
        );
        const { secret } = await this.oneTimeTokenService.issue(
          {
            identity,
            type: AuthTokenType.NGOHUB_REVOKE,
            form: AuthTokenForm.LINK,
            sentTo: organization.email,
          },
          manager,
        );
        return { admin, identity, revokeSecret: secret };
      })
      .catch((error) => this.uniqueToAuthError(error));

    this.logger.log(
      `NGO Hub admin ${profile.subject} joined organization ${organization.id} as admin ${admin.id} (CUI ${taxId})`,
    );
    this.actionsArchiveFacade.trackEvent(
      TrackedEventName.NGOHUB_ADMIN_JOINED,
      {
        adminId: admin.id,
        adminName: admin.name,
        ngohubOrganizationId: profile.organization.id,
        taxId,
      },
      admin,
    );
    await this.notifyOtherAdmins(organization, identity, admin, revokeSecret);
    if (validate) await this.announceValidated(organization, profile);

    return this.webSession.start(identity, client);
  }

  private async notifyOtherAdmins(
    organization: IOrganizationModel,
    joined: IAuthIdentityModel,
    admin: { name: string; email: string },
    revokeSecret: string,
  ): Promise<void> {
    const others = (
      await this.authIdentityFacade.findByOrganizationId(organization.id)
    )
      .filter(
        (other) =>
          other.id !== joined.id &&
          other.status !== AuthIdentityStatus.DISABLED,
      )
      .map((other) => other.email);
    // V15: nobody in the NGO to tell (no other admin, or only disabled ones). The super admins get the
    // same email and link instead, so someone who can act sees every NGO Hub join.
    const recipients = others.length
      ? others
      : (await this.authIdentityFacade.findSuperAdmins())
          .filter(
            (superAdmin) => superAdmin.status === AuthIdentityStatus.ACTIVE,
          )
          .map((superAdmin) => superAdmin.email);
    if (!recipients.length) {
      this.logger.warn(
        `NGO Hub admin ${joined.id} joined organization ${organization.id}; no admin or super admin to tell`,
      );
      return;
    }

    try {
      await this.authMailer.sendToEach(
        recipients,
        UserType.ADMIN,
        AUTH_EMAILS.ngohubAdminJoined(
          this.authMailer.ngohubRevokeUrl(revokeSecret),
          organization.name,
          admin.name,
          admin.email,
        ),
      );
    } catch (error) {
      // The admin is in and the history has it; a lost email must not undo the login.
      this.logger.error(
        `Could not email the admins of ${organization.id} about NGO Hub admin ${joined.id}: ${error}`,
      );
    }
  }

  // The NGO's admins learn it is validated, like after a super admin's validation. Best effort.
  private async announceValidated(
    organization: IOrganizationModel,
    profile: NgoHubProfile,
  ): Promise<void> {
    this.logger.log(
      `Organization ${organization.id} validated through NGO Hub organization ${profile.organization.id} (admin ${profile.subject})`,
    );
    try {
      const admins = (
        await this.authIdentityFacade.findByOrganizationId(organization.id)
      )
        .filter((admin) => admin.status !== AuthIdentityStatus.DISABLED)
        .map((admin) => admin.email);
      if (!admins.length) return;
      await this.authMailer.sendToEach(
        admins,
        UserType.ADMIN,
        AUTH_EMAILS.organizationValidated(
          organization.name,
          this.authMailer.loginUrl(),
        ),
      );
    } catch (error) {
      this.logger.error(
        `Could not email the admins of ${organization.id} about its validation: ${error}`,
      );
    }
  }

  // Q16 (14 December 2026): a VIC admin who is no longer an admin in NGO Hub keeps the VIC role; the
  // NGO's other active admins are told, or the super admins when there is no one else (as in V15).
  // Once a day per login, however often they log in. Best effort: the login stands.
  private async reportDemoted(
    organization: IOrganizationModel,
    identity: IAuthIdentityModel,
    profile: NgoHubProfile,
  ): Promise<void> {
    this.logger.warn(
      `VIC login ${identity.id} of organization ${organization.id} is ${profile.organization.role} in NGO Hub, not admin`,
    );
    try {
      const first = await this.redis.set(
        `ngohub:admin-demoted:${identity.id}`,
        '1',
        'EX',
        24 * 60 * 60,
        'NX',
      );
      if (first !== 'OK') return;
      const others = (
        await this.authIdentityFacade.findByOrganizationId(organization.id)
      )
        .filter(
          (other) =>
            other.id !== identity.id &&
            other.status === AuthIdentityStatus.ACTIVE,
        )
        .map((other) => other.email);
      const recipients = others.length
        ? others
        : (await this.authIdentityFacade.findSuperAdmins())
            .filter(
              (superAdmin) => superAdmin.status === AuthIdentityStatus.ACTIVE,
            )
            .map((superAdmin) => superAdmin.email);
      if (!recipients.length) return;
      await this.authMailer.sendToEach(
        recipients,
        UserType.ADMIN,
        AUTH_EMAILS.ngohubAdminDemoted(
          this.authMailer.loginUrl(),
          organization.name,
          profile.name?.trim() || profile.email,
          profile.email,
        ),
      );
    } catch (error) {
      this.logger.error(
        `Could not tell the admins of ${organization.id} that login ${identity.id} is no longer an NGO Hub admin: ${error}`,
      );
    }
  }

  // Once a day per NGO, however often the NGO Hub admin tries again. Best effort: the refusal stands.
  private async reportBlocked(
    organization: IOrganizationModel,
    profile: NgoHubProfile,
  ): Promise<void> {
    this.logger.warn(
      `NGO Hub admin ${profile.subject} refused: organization ${organization.id} (CUI ${organization.taxId}) is ${organization.status}, not validated`,
    );
    try {
      const first = await this.redis.set(
        `ngohub:blocked-by-unvalidated:${organization.id}`,
        '1',
        'EX',
        24 * 60 * 60,
        'NX',
      );
      if (first !== 'OK') return;
      const superAdmins = (await this.authIdentityFacade.findSuperAdmins())
        .filter((superAdmin) => superAdmin.status === AuthIdentityStatus.ACTIVE)
        .map((superAdmin) => superAdmin.email);
      if (!superAdmins.length) return;
      await this.authMailer.sendToEach(
        superAdmins,
        UserType.ADMIN,
        AUTH_EMAILS.ngohubBlockedByUnvalidated(
          organization,
          organization.status === OrganizationStatus.PENDING,
          profile.organization.name,
          profile.name?.trim() || profile.email,
          profile.email,
          this.authMailer.validationPageUrl(),
        ),
      );
    } catch (error) {
      this.logger.error(
        `Could not tell the super admins about organization ${organization.id}: ${error}`,
      );
    }
  }

  // The organization remembers its NGO Hub id the first time it is matched by CUI.
  private async linkOrganization(
    organization: IOrganizationModel,
    claim: NgoHubOrganizationClaim,
    manager: EntityManager,
  ): Promise<void> {
    if (organization.ngohubOrganizationId) return;
    await this.organizationFacade.updateOrganization(
      organization.id,
      { ngohubOrganizationId: claim.id },
      manager,
    );
  }

  // Two NGO Hub logins racing for the same link or organization: the unique keys refuse the second.
  private uniqueToAuthError(error: unknown): never {
    if (isUniqueViolation(error)) {
      const constraint = (error as { constraint?: string }).constraint ?? '';
      if (constraint.startsWith('auth_identity_provider')) {
        throw new AuthException(AuthExceptionCodes.AUTH_018);
      }
      if (constraint.startsWith('organization_ngohub')) {
        throw new AuthException(AuthExceptionCodes.AUTH_016);
      }
      throw new AuthException(AuthExceptionCodes.AUTH_009);
    }
    throw error;
  }
}

function sameOrganization(
  organization: IOrganizationModel,
  claim: NgoHubOrganizationClaim,
  taxId: string,
): boolean {
  if (organization.ngohubOrganizationId) {
    return organization.ngohubOrganizationId === claim.id;
  }
  return !!taxId && organization.taxId === taxId;
}

// Confirmed, not validated yet, and the person is an admin of it in NGO Hub.
function mustValidate(
  organization: IOrganizationModel,
  claim: NgoHubOrganizationClaim,
): boolean {
  return (
    organization.status === OrganizationStatus.ACTIVE &&
    !organization.validatedAt &&
    claim.role === 'admin'
  );
}

// Compared without case, diacritics or repeated spaces: "Asociația  X" is "asociatia x".
const plain = (value?: string | null): string =>
  (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

function canAdoptCui(
  organization: IOrganizationModel,
  claim: NgoHubOrganizationClaim,
  taxId: string,
): boolean {
  if (!taxId || organization.taxId || organization.ngohubOrganizationId) {
    return false;
  }
  const same = (a?: string | null, b?: string | null): boolean =>
    !!plain(a) && plain(a) === plain(b);
  return (
    same(organization.name, claim.name) || same(organization.email, claim.email)
  );
}

const joined = (...parts: (string | null | undefined)[]): string =>
  parts
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(', ');

// Only the fields VIC already has (decision 7). Address: NGO Hub's `address` with its city and county.
export function ngohubPrefill(
  profile: NgoHubProfile,
): NgoHubRegistrationPrefill {
  const claim = profile.organization;
  const [firstName, ...rest] = (profile.name ?? '').trim().split(/\s+/);
  return {
    organization: {
      name: claim.name?.trim() ?? '',
      taxId: normalizeCui(String(claim.cui ?? '')),
      email: claim.email ?? '',
      phone: claim.phone ?? '',
      address: joined(
        claim.address,
        claim.city?.name,
        claim.county?.name ? `jud. ${claim.county.name}` : null,
      ),
      description: claim.short_description ?? '',
      website: claim.website ?? '',
      logoUrl: claim.logo_url ?? null,
    },
    admin: {
      email: profile.email,
      firstName: firstName ?? '',
      lastName: rest.join(' '),
    },
  };
}
