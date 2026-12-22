import { Injectable } from '@nestjs/common';
import { OrderDirection } from 'src/common/enums/order-direction.enum';
import { IUseCaseService } from 'src/common/interfaces/use-case-service.interface';
import { IOrganizationModel } from 'src/modules/organization/models/organization.model';
import { OrganizationFacadeService } from 'src/modules/organization/services/organization.facade';
import { IAdminUserModel } from 'src/modules/user/models/admin-user.model';
import { UserFacadeService } from 'src/modules/user/services/user-facade.service';
import { OrganizationAnafCheckService } from './organization-anaf-check.service';

export type PendingOrganization = IOrganizationModel & {
  firstAdmin: IAdminUserModel;
};

// Super admins: NGOs confirmed by their first admin and not validated yet, oldest first, with what ANAF
// says about their CUI.
@Injectable()
export class ListPendingValidationUseCase
  implements IUseCaseService<PendingOrganization[]>
{
  constructor(
    private readonly organizationFacade: OrganizationFacadeService,
    private readonly userFacade: UserFacadeService,
    private readonly anafCheck: OrganizationAnafCheckService,
  ) {}

  async execute(): Promise<PendingOrganization[]> {
    const organizations = await this.organizationFacade.findPendingValidation();

    // NGOs ANAF did not answer for at registration (down, slow): asked again, all in one request.
    const checked = await this.anafCheck.check(
      organizations.filter((organization) => !organization.anafCheck),
    );

    return Promise.all(
      organizations.map(async (organization) => {
        // The first admin is the one who registered the NGO.
        const admins = await this.userFacade.findManyAdminUsers({
          organizationId: organization.id,
          limit: 1,
          page: 1,
          orderBy: 'createdOn',
          orderDirection: OrderDirection.ASC,
        });
        return {
          ...organization,
          anafCheck:
            organization.anafCheck ?? checked.get(organization.id) ?? null,
          firstAdmin: admins.items[0] ?? null,
        };
      }),
    );
  }
}
