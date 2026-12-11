import { Injectable } from '@nestjs/common';
import { IUseCaseService } from 'src/common/interfaces/use-case-service.interface';
import { AuthProvider } from 'src/modules/auth/enums/auth.enums';
import { AuthIdentityFacade } from 'src/modules/auth/services/auth-identity.facade';

// Settings > Date și securitate: whether this admin's login is linked to an NGO Hub account
// (they can also enter with "Continuă cu NGO Hub"). Only a yes or no: the NGO Hub id stays server-side.
@Injectable()
export class GetNgoHubLinkUseCase
  implements IUseCaseService<{ linked: boolean }>
{
  constructor(private readonly authIdentityFacade: AuthIdentityFacade) {}

  public async execute(identityId: string): Promise<{ linked: boolean }> {
    const link = await this.authIdentityFacade.findProviderLinkOf(
      identityId,
      AuthProvider.NGOHUB,
    );
    return { linked: !!link };
  }
}
