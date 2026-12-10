import {
  AuthIdentityStatus,
  AuthProvider,
  AuthRealm,
} from 'src/modules/auth/enums/auth.enums';
import { AuthExceptionCodes } from 'src/modules/auth/exceptions/exceptions';
import { IAuthIdentityModel } from 'src/modules/auth/models/auth-identity.model';
import { AuthIdentityFacade } from 'src/modules/auth/services/auth-identity.facade';
import { AppleTokenService } from 'src/modules/auth/services/social/apple-token.service';
import { SocialTokenVerifierService } from 'src/modules/auth/services/social/social-token-verifier.service';
import { ResendVerificationUseCase } from './resend-verification.usecase';
import { AdminContextHelper } from './token-purpose.helper';
import { WebSessionHelper } from './web-session.helper';
import { WebSocialLoginUseCase } from './web-social-login.usecase';

const identity = (
  overrides: Partial<IAuthIdentityModel> = {},
): IAuthIdentityModel => ({
  id: 'identity-id',
  realm: AuthRealm.WEB,
  email: 'ana@example.ro',
  status: AuthIdentityStatus.ACTIVE,
  superAdmin: false,
  emailVerifiedAt: new Date(),
  lastLoginAt: null,
  legacyCognitoUsername: null,
  userId: 'user-id',
  createdOn: new Date(),
  updatedOn: new Date(),
  ...overrides,
});

describe('WebSocialLoginUseCase', () => {
  let facade: { findIdentity: jest.Mock; updateIdentity: jest.Mock };
  let session: { start: jest.Mock };
  let adminContext: { awaitsOrganizationConfirmation: jest.Mock };
  let resendVerification: { execute: jest.Mock };
  let useCase: WebSocialLoginUseCase;

  beforeEach(() => {
    facade = {
      findIdentity: jest.fn(),
      updateIdentity: jest.fn(async (id, options) =>
        identity({ id, ...options }),
      ),
    };
    session = { start: jest.fn().mockResolvedValue({ accessToken: 'jwt' }) };
    adminContext = {
      awaitsOrganizationConfirmation: jest.fn().mockResolvedValue(false),
    };
    resendVerification = { execute: jest.fn() };
    useCase = new WebSocialLoginUseCase(
      {
        verify: jest.fn().mockResolvedValue({
          email: 'ana@example.ro',
          emailVerified: true,
        }),
      } as unknown as SocialTokenVerifierService,
      facade as unknown as AuthIdentityFacade,
      session as unknown as WebSessionHelper,
      {} as AppleTokenService,
      adminContext as unknown as AdminContextHelper,
      resendVerification as unknown as ResendVerificationUseCase,
    );
  });

  it('an invited admin who never opened the invite is logged in and confirmed by Google', async () => {
    facade.findIdentity.mockResolvedValue(
      identity({ status: AuthIdentityStatus.PENDING, emailVerifiedAt: null }),
    );

    await useCase.execute(AuthProvider.GOOGLE, 'google-token');

    expect(facade.updateIdentity).toHaveBeenCalledWith('identity-id', {
      status: AuthIdentityStatus.ACTIVE,
      emailVerifiedAt: expect.any(Date),
    });
    expect(session.start).toHaveBeenCalled();
    expect(resendVerification.execute).not.toHaveBeenCalled();
  });

  it('a new NGO still waiting for its confirmation gets the link again and AUTH_003', async () => {
    facade.findIdentity.mockResolvedValue(
      identity({ status: AuthIdentityStatus.PENDING, emailVerifiedAt: null }),
    );
    adminContext.awaitsOrganizationConfirmation.mockResolvedValue(true);

    await expect(
      useCase.execute(AuthProvider.GOOGLE, 'google-token'),
    ).rejects.toMatchObject({
      response: { code_error: AuthExceptionCodes.AUTH_003 },
    });
    expect(resendVerification.execute).toHaveBeenCalledWith(
      AuthRealm.WEB,
      'ana@example.ro',
    );
    expect(session.start).not.toHaveBeenCalled();
  });

  it('an active admin logs in without changes', async () => {
    facade.findIdentity.mockResolvedValue(identity());

    await useCase.execute(AuthProvider.GOOGLE, 'google-token');

    expect(facade.updateIdentity).not.toHaveBeenCalled();
    expect(session.start).toHaveBeenCalled();
  });
});
