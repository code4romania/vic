import { Injectable, Logger } from '@nestjs/common';
import { AuthConfigService } from 'src/infrastructure/config/auth.config';
import { Language } from 'src/modules/user/enums/user.enum';
import { IUseCaseService } from 'src/common/interfaces/use-case-service.interface';
import { AUTH_EMAILS } from 'src/modules/auth/constants/auth-emails';
import {
  AuthIdentityStatus,
  AuthRealm,
  AuthTokenForm,
  AuthTokenType,
} from 'src/modules/auth/enums/auth.enums';
import {
  AuthException,
  AuthExceptionCodes,
} from 'src/modules/auth/exceptions/exceptions';
import { AuthIdentityFacade } from 'src/modules/auth/services/auth-identity.facade';
import { AuthMailerService } from 'src/modules/auth/services/auth-mailer.service';
import { AuthRateLimitService } from 'src/modules/auth/services/auth-rate-limit.service';
import { OneTimeTokenService } from 'src/modules/auth/services/one-time-token.service';
import { swallowRateLimit } from './auth-usecase.helpers';
import { ResendVerificationUseCase } from './resend-verification.usecase';
import { AdminContextHelper } from './token-purpose.helper';

export interface RequestLoginResult {
  maskedEmail: string;
}

// VIC 2.0 (#514): login without passwords.
// Web (NGO admins): a magic link, valid 15 minutes. Only existing admin logins get one; any other email
// gets the same answer, so the page cannot be used to find out who has an account.
// Mobile (volunteers): a 6-digit code, valid 15 minutes. An unknown email gets a login here: signing up
// and logging in are the same step, and the profile is filled in after the first login.
@Injectable()
export class RequestLoginUseCase
  implements IUseCaseService<RequestLoginResult>
{
  private readonly logger = new Logger(RequestLoginUseCase.name);

  constructor(
    private readonly authIdentityFacade: AuthIdentityFacade,
    private readonly oneTimeTokenService: OneTimeTokenService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly authMailer: AuthMailerService,
    private readonly resendVerification: ResendVerificationUseCase,
    private readonly adminContext: AdminContextHelper,
    private readonly authConfig: AuthConfigService,
  ) {}

  // ip: the client's address, for the app's per-client limit (the web sends links to known admins only).
  // language: the language of the app screen that asked. The email goes out in the account's language;
  // someone with no account language yet gets it in the language of the screen they are looking at.
  async execute(
    realm: AuthRealm,
    email: string,
    ip?: string,
    language?: Language | null,
  ): Promise<RequestLoginResult> {
    const maskedEmail = this.oneTimeTokenService.maskEmail(email);
    return realm === AuthRealm.WEB
      ? this.requestWeb(email, maskedEmail, language)
      : this.requestMobile(email, maskedEmail, ip, language);
  }

  private async requestWeb(
    email: string,
    maskedEmail: string,
    language?: Language | null,
  ): Promise<RequestLoginResult> {
    const identity = await this.authIdentityFacade.findIdentity({
      realm: AuthRealm.WEB,
      email,
    });

    // A volunteer on the web login is sent to the app (decisions R19).
    if (!identity) {
      const volunteer = await this.authIdentityFacade.findIdentity({
        realm: AuthRealm.MOBILE,
        email,
      });
      if (volunteer) throw new AuthException(AuthExceptionCodes.AUTH_012);
      return { maskedEmail };
    }
    if (identity.status === AuthIdentityStatus.DISABLED) return { maskedEmail };

    // A newly registered NGO whose admin never confirmed the email: the confirmation link again, since
    // it is the one that activates the organization (and logs in). An invited admin who never opened
    // the invite gets a login link: using it confirms the email.
    if (
      !identity.emailVerifiedAt &&
      (await this.adminContext.awaitsOrganizationConfirmation(identity))
    ) {
      await this.resendVerification.execute(AuthRealm.WEB, email, language);
      return { maskedEmail };
    }

    await swallowRateLimit(async () => {
      await this.rateLimit.assertCanIssue(identity.id, AuthTokenType.LOGIN);
      const { secret } = await this.oneTimeTokenService.issue({
        identity,
        type: AuthTokenType.LOGIN,
        form: AuthTokenForm.LINK,
      });
      await this.authMailer.send(
        identity.email,
        AUTH_EMAILS.loginLink(this.authMailer.loginLinkUrl(secret)),
        (await this.authMailer.languageOfUser(identity.userId)) ?? language,
      );
    });

    return { maskedEmail };
  }

  private async requestMobile(
    email: string,
    maskedEmail: string,
    ip?: string,
    language?: Language | null,
  ): Promise<RequestLoginResult> {
    // App Store / Google Play review: the reviewer's email gets the fixed code from the settings,
    // with no email and no rate limit (reviewers retry, often from shared addresses).
    const review = this.authConfig.reviewLogin;
    const isReview = !!review && email.trim().toLowerCase() === review.email;

    // Before anything is created: a client sending codes to many addresses stops here (AUTH_010)
    if (!isReview) await this.rateLimit.assertCanRequestMobileCode(ip);

    let identity = await this.authIdentityFacade.findIdentity({
      realm: AuthRealm.MOBILE,
      email,
    });
    if (identity?.status === AuthIdentityStatus.DISABLED) {
      throw new AuthException(AuthExceptionCodes.AUTH_004);
    }
    if (!identity) {
      identity = await this.authIdentityFacade.createIdentity({
        realm: AuthRealm.MOBILE,
        email,
        status: AuthIdentityStatus.PENDING,
      });
    }

    if (isReview) {
      await this.oneTimeTokenService.issue({
        identity,
        type: AuthTokenType.LOGIN,
        form: AuthTokenForm.CODE,
        fixedCode: review.code,
      });
      this.logger.log(
        `Store review login code issued (identity ${identity.id})`,
      );
      return { maskedEmail };
    }

    // Shown in the app ("wait a minute"): the sign-up is open, so it tells nobody anything new.
    await this.rateLimit.assertCanIssue(identity.id, AuthTokenType.LOGIN);
    const { secret } = await this.oneTimeTokenService.issue({
      identity,
      type: AuthTokenType.LOGIN,
      form: AuthTokenForm.CODE,
    });
    await this.authMailer.send(
      identity.email,
      AUTH_EMAILS.loginCode(secret),
      (await this.authMailer.languageOfUser(identity.userId)) ?? language,
    );

    return { maskedEmail };
  }
}
