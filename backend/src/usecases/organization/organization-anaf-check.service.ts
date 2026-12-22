import { Injectable, Logger } from '@nestjs/common';
import { AnafClient } from 'src/infrastructure/providers/anaf/anaf.client';
import { AnafCheck } from 'src/modules/organization/anaf';
import { OrganizationFacadeService } from 'src/modules/organization/services/organization.facade';

// Checks NGOs' CUIs at ANAF and keeps the answer on the organization (anaf_check). When ANAF fails
// nothing is saved, so the next look at the validation page tries again; it never fails the caller.
@Injectable()
export class OrganizationAnafCheckService {
  private readonly logger = new Logger(OrganizationAnafCheckService.name);

  constructor(
    private readonly anaf: AnafClient,
    private readonly organizationFacade: OrganizationFacadeService,
  ) {}

  // Organization id to its saved check, for those ANAF answered.
  async check(
    organizations: { id: string; taxId: string | null }[],
  ): Promise<Map<string, AnafCheck>> {
    const saved = new Map<string, AnafCheck>();
    const withCui = organizations.filter((organization) => organization.taxId);
    if (!withCui.length) return saved;
    try {
      const answers = await this.anaf.lookup(
        withCui.map((organization) => organization.taxId),
      );
      if (!answers) return saved;
      for (const organization of withCui) {
        const anafCheck = answers.get(organization.taxId);
        if (!anafCheck) continue;
        await this.organizationFacade.updateOrganization(organization.id, {
          anafCheck,
        });
        saved.set(organization.id, anafCheck);
      }
    } catch (error) {
      this.logger.warn(`ANAF check not saved: ${error}`);
    }
    return saved;
  }
}
