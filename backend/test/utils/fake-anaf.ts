import { AnafCheck } from 'src/modules/organization/anaf';

// No call to ANAF in tests: every CUI is a registered, active association named after `names`, or not
// found. `down` answers like ANAF being unreachable.
export class FakeAnafClient {
  names = new Map<string, string>([['12345674', 'ASOCIAȚIA NOUĂ']]);
  down = false;
  calls: string[][] = [];

  async lookup(cuis: string[]): Promise<Map<string, AnafCheck> | null> {
    this.calls.push(cuis);
    if (this.down) return null;
    const checkedAt = new Date().toISOString();
    return new Map(
      cuis.map((cui): [string, AnafCheck] => {
        const name = this.names.get(cui);
        return [
          cui,
          name
            ? {
                checkedAt,
                found: true,
                name,
                address: 'MUN. BUCUREŞTI, SECTOR 1, STR. EXEMPLU, NR.1',
                county: 'MUNICIPIUL BUCUREŞTI',
                registrationStatus: 'INREGISTRAT din data 01.07.2023',
                legalForm: 'PERSOANA JURIDICA FARA SCOP PATRIMONIAL',
                deregisteredOn: null,
                inactive: false,
              }
            : { checkedAt, found: false },
        ];
      }),
    );
  }
}
