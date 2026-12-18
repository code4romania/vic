import { DataSource } from 'typeorm';
import {
  LinkNgoHubOrganizationsUseCase,
  NgoHubOrganizationRecord,
} from 'src/usecases/organization/link-ngohub-organizations.usecase';
import {
  ApplyNgoHubLinksUseCase,
  LINK_COLUMNS,
  LinkSheetRow,
  linkSheetRows,
  readLinkDecisions,
  writeLinkSheet,
} from 'src/usecases/organization/ngohub-link-sheet';
import * as XLSX from 'xlsx';
import { createTestDataSource, truncate } from './utils/test-data-source';

// Login with NGO Hub, issue 06: npm run ngohub:link-orgs.
describe('Linking VIC organizations to NGO Hub (e2e)', () => {
  let dataSource: DataSource;
  let useCase: LinkNgoHubOrganizationsUseCase;
  let counter = 0;

  const vic = async (
    fields: {
      name?: string;
      taxId?: string | null;
      email?: string;
      phone?: string;
      ngohubId?: number;
    } = {},
  ): Promise<string> => {
    counter++;
    return (
      await dataSource.query(
        `INSERT INTO organization (name, email, phone, status, tax_id, ngohub_organization_id)
         VALUES ($1, $2, $3, 'active', $4, $5) RETURNING id`,
        [
          fields.name ?? `Org ${counter}`,
          fields.email ?? `org${counter}@vic.ro`,
          fields.phone ?? `+4070000${String(counter).padStart(4, '0')}`,
          fields.taxId ?? null,
          fields.ngohubId ?? null,
        ],
      )
    )[0].id;
  };

  const hub = (
    id: number,
    fields: Partial<NgoHubOrganizationRecord> = {},
  ): NgoHubOrganizationRecord => ({
    id,
    cui: null,
    name: `Hub ${id}`,
    email: `hub${id}@ngohub.ro`,
    phone: `+4079999${String(id).padStart(4, '0')}`,
    ...fields,
  });

  const linkOf = async (id: string): Promise<number | null> =>
    (
      await dataSource.query(
        `SELECT ngohub_organization_id AS id FROM organization WHERE id = $1`,
        [id],
      )
    )[0].id;

  beforeAll(async () => {
    dataSource = await createTestDataSource();
    useCase = new LinkNgoHubOrganizationsUseCase(dataSource);
  });

  beforeEach(async () => {
    await truncate(dataSource, ['organization']);
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('a dry run reports exact CUI matches and writes nothing', async () => {
    const exact = await vic({ taxId: '12345678' });
    const report = await useCase.execute([hub(1, { cui: 'RO 012345678' })], {
      apply: false,
    });

    expect(report.exact).toEqual([
      expect.objectContaining({ vicId: exact, ngohubId: 1, cui: '12345678' }),
    ]);
    expect(report.applied).toBe(0);
    expect(await linkOf(exact)).toBeNull();
  });

  it('--apply writes only exact CUI matches; candidates and conflicts stay unwritten', async () => {
    const exact = await vic({ taxId: '12345678' });
    const byName = await vic({ name: 'Asociația Ăla-Bala', taxId: null });
    const byPhone = await vic({ phone: '0712 345 678' });
    const twoOnHub = await vic({ taxId: '22222222' });
    const linked = await vic({ taxId: '33333333', ngohubId: 9 });
    const alone = await vic();

    const report = await useCase.execute(
      [
        hub(1, { cui: '12345678' }),
        hub(2, { name: 'ASOCIATIA ALA BALA' }),
        hub(3, { phone: '+40712345678' }),
        hub(4, { cui: '22222222' }),
        hub(5, { cui: 'RO22222222' }),
        hub(6, { cui: '33333333' }),
      ],
      { apply: true },
    );

    expect(report.applied).toBe(1);
    expect(await linkOf(exact)).toBe(1);
    for (const id of [byName, byPhone, twoOnHub, alone]) {
      expect(await linkOf(id)).toBeNull();
    }
    expect(await linkOf(linked)).toBe(9);

    expect(report.alreadyLinked).toBe(1);
    expect(report.candidates).toEqual([
      expect.objectContaining({ vicId: byName, ngohubId: 2, on: ['name'] }),
      expect.objectContaining({ vicId: byPhone, ngohubId: 3, on: ['phone'] }),
    ]);
    expect(report.conflicts).toEqual([
      expect.objectContaining({ vicId: twoOnHub, cui: '22222222' }),
    ]);
    expect(report.unmatched).toBe(1);
  });

  it('never takes an NGO Hub id another VIC organization already has', async () => {
    await vic({ taxId: '87654321', ngohubId: 1 });
    const other = await vic({ taxId: '12345678' });

    const report = await useCase.execute([hub(1, { cui: '12345678' })], {
      apply: true,
    });

    expect(report.exact).toEqual([]);
    expect(report.conflicts).toEqual([
      expect.objectContaining({
        vicId: other,
        reason: expect.stringContaining('already linked'),
      }),
    ]);
    expect(await linkOf(other)).toBeNull();
  });

  it('leaves an organization a login linked since the report', async () => {
    const org = await vic({ taxId: '12345678' });
    const dry = await useCase.execute([hub(1, { cui: '12345678' })], {
      apply: false,
    });
    expect(dry.exact).toHaveLength(1);
    await dataSource.query(
      `UPDATE organization SET ngohub_organization_id = 7 WHERE id = $1`,
      [org],
    );

    const report = await useCase.execute([hub(1, { cui: '12345678' })], {
      apply: true,
    });
    expect(report.applied).toBe(0);
    expect(await linkOf(org)).toBe(7);
  });

  // Q15 (14 December 2026): decided by hand in Excel.
  describe('the Excel sheet', () => {
    // A person edits the sheet: Decizie per row (by VIC name), as Excel would save it.
    const decide = (
      file: Buffer,
      decisions: Record<string, string>,
    ): Buffer => {
      const workbook = XLSX.read(file, { type: 'buffer' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, string>>(sheet, {
        defval: '',
        raw: false,
      });
      for (const row of rows) {
        const decision = decisions[row[LINK_COLUMNS.vicName]];
        if (decision !== undefined) row[LINK_COLUMNS.decision] = decision;
      }
      const out = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        out,
        XLSX.utils.json_to_sheet(rows, { header: Object.values(LINK_COLUMNS) }),
        workbook.SheetNames[0],
      );
      return XLSX.write(out, { type: 'buffer', bookType: 'xlsx' });
    };

    it('proposes every match with a reason and a confidence; exact CUI and name + email + phone come prefilled DA', async () => {
      await vic({ name: 'Cu CUI', taxId: 'RO 14186770' });
      await vic({ name: 'Toate trei', email: 'a@x.ro', phone: '0712000001' });
      await vic({ name: 'Doua', email: 'b@x.ro', phone: '0712000002' });
      await vic({ name: 'Unul' });
      await vic({
        name: 'Alt CUI',
        taxId: '18547290',
        email: 'c@x.ro',
        phone: '0712000003',
      });
      const report = await useCase.execute(
        [
          hub(1, { cui: '14186770', name: 'Hub CUI' }),
          hub(2, {
            name: 'Toate trei',
            email: 'A@x.ro',
            phone: '+40 712 000 001',
          }),
          hub(3, { name: 'Altceva', email: 'b@x.ro', phone: '0712000002' }),
          hub(4, { name: 'unul' }),
          hub(5, {
            cui: '27718870',
            name: 'Alt CUI',
            email: 'c@x.ro',
            phone: '0712000003',
          }),
        ],
        { apply: false },
      );
      const rows = linkSheetRows(report);
      const by = (name: string): LinkSheetRow | undefined =>
        rows.find((row) => row.vicName === name);
      expect(by('Cu CUI')).toMatchObject({
        ngohubId: 1,
        ngohubName: 'Hub CUI',
        reason: 'CUI identic',
        confidence: 'mare',
        decision: 'DA',
      });
      expect(by('Toate trei')).toMatchObject({
        ngohubId: 2,
        reason: 'nume, email, telefon identic',
        confidence: 'mare',
        decision: 'DA',
      });
      expect(by('Doua')).toMatchObject({
        ngohubId: 3,
        confidence: 'medie',
        decision: 'NU',
      });
      expect(by('Unul')).toMatchObject({
        ngohubId: 4,
        reason: 'nume identic',
        confidence: 'mică',
        decision: 'NU',
      });
      expect(by('Alt CUI')).toMatchObject({
        ngohubId: 5,
        confidence: 'mică',
        decision: 'NU',
      });
      expect(by('Alt CUI').reason).toContain('CUI diferit');
      // the high-confidence rows first
      expect(rows.slice(0, 2).map((row) => row.confidence)).toEqual([
        'mare',
        'mare',
      ]);

      // The written sheet reads back: the DA rows only.
      const { decisions, skipped } = readLinkDecisions(writeLinkSheet(rows));
      expect(decisions.map((d) => d.ngohubId).sort()).toEqual([1, 2]);
      expect(skipped).toEqual([]);
    });

    it('import: a dry run writes nothing; --apply links the DA rows only, as decided by the person', async () => {
      const a = await vic({ name: 'Cu CUI', taxId: '14186770' });
      const b = await vic({
        name: 'Doua',
        email: 'b@x.ro',
        phone: '0712000002',
      });
      const c = await vic({ name: 'Unul' });
      const report = await useCase.execute(
        [
          hub(1, { cui: '14186770' }),
          hub(3, { email: 'b@x.ro', phone: '0712000002' }),
          hub(4, { name: 'Unul' }),
        ],
        { apply: false },
      );
      // The person refuses the CUI match, accepts the medium one.
      const file = decide(writeLinkSheet(linkSheetRows(report)), {
        'Cu CUI': 'NU',
        Doua: 'da ',
      });
      const apply = new ApplyNgoHubLinksUseCase(dataSource);

      const dry = await apply.execute(readLinkDecisions(file).decisions, {
        apply: false,
      });
      expect(dry.linked.map((link) => link.vicId)).toEqual([b]);
      expect(await linkOf(b)).toBeNull();

      const done = await apply.execute(readLinkDecisions(file).decisions, {
        apply: true,
      });
      expect(done.applied).toBe(1);
      expect(await linkOf(a)).toBeNull();
      expect(await linkOf(b)).toBe(3);
      expect(await linkOf(c)).toBeNull();

      // Run again: nothing more, nothing refused.
      const again = await apply.execute(readLinkDecisions(file).decisions, {
        apply: true,
      });
      expect(again).toMatchObject({
        applied: 0,
        alreadyLinked: 1,
        refused: [],
      });
    });

    it('import refuses what would link twice, an NGO Hub id already taken, an unknown organization; skips an unreadable decision', async () => {
      const a = await vic({ name: 'A' });
      const b = await vic({ name: 'B' });
      const c = await vic({ name: 'C' });
      await vic({ name: 'Luat', ngohubId: 9 });
      const decisions = [
        { row: 2, vicId: a, ngohubId: 1 },
        { row: 3, vicId: a, ngohubId: 2 }, // A twice
        { row: 4, vicId: b, ngohubId: 5 },
        { row: 5, vicId: c, ngohubId: 5 }, // NGO Hub 5 twice
        { row: 6, vicId: '00000000-0000-0000-0000-000000000000', ngohubId: 6 },
      ];
      const linked = await vic({ name: 'D' });
      decisions.push({ row: 7, vicId: linked, ngohubId: 9 }); // 9 is Luat's
      const report = await new ApplyNgoHubLinksUseCase(dataSource).execute(
        decisions,
        { apply: true },
      );
      expect(report.applied).toBe(0);
      expect(report.refused.map((r) => r.row)).toEqual([2, 3, 4, 5, 6, 7]);
      for (const id of [a, b, c, linked]) expect(await linkOf(id)).toBeNull();

      const sheet = XLSX.utils.json_to_sheet(
        [
          {
            [LINK_COLUMNS.vicId]: a,
            [LINK_COLUMNS.ngohubId]: '1',
            [LINK_COLUMNS.decision]: 'poate',
          },
          {
            [LINK_COLUMNS.vicId]: 'x',
            [LINK_COLUMNS.ngohubId]: '1',
            [LINK_COLUMNS.decision]: 'DA',
          },
        ],
        { header: Object.values(LINK_COLUMNS) },
      );
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, 'Foaie');
      const { decisions: none, skipped } = readLinkDecisions(
        XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }),
      );
      expect(none).toEqual([]);
      expect(skipped.map((s) => s.row)).toEqual([2, 3]);
    });
  });
});
