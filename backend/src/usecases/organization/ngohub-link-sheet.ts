import { Injectable, Logger } from '@nestjs/common';
import { normalizeCui } from 'src/modules/organization/cui';
import { DataSource } from 'typeorm';
import * as XLSX from 'xlsx';
import {
  LinkNgoHubReport,
  MatchField,
} from './link-ngohub-organizations.usecase';

// Decision of 14 December 2026 (Q15): old VIC organizations are linked to NGO Hub by hand, from an Excel
// sheet. `ngohub:link-orgs --xlsx` writes the proposals (exact CUI and full name + email + phone matches
// prefilled DA), a person sets Decizie to DA or NU on each row, and `ngohub:link-orgs:import` links the DA
// rows only (dry run unless --apply).

export const LINK_SHEET_NAME = 'Legare NGO Hub';

export const LINK_COLUMNS = {
  vicId: 'ID VIC',
  vicName: 'ONG VIC',
  vicCui: 'CUI VIC',
  ngohubId: 'ID NGO Hub',
  ngohubName: 'ONG NGO Hub propus',
  ngohubCui: 'CUI NGO Hub',
  reason: 'Motiv',
  confidence: 'Încredere',
  decision: 'Decizie (DA/NU)',
} as const;

export type LinkConfidence = 'mare' | 'medie' | 'mică' | 'conflict';

export interface LinkSheetRow {
  vicId: string;
  vicName: string;
  vicCui: string;
  ngohubId: number;
  ngohubName: string;
  ngohubCui: string;
  reason: string;
  confidence: LinkConfidence;
  decision: 'DA' | 'NU';
}

const FIELD_NAMES: Record<MatchField, string> = {
  name: 'nume',
  email: 'email',
  phone: 'telefon',
};

const ORDER: LinkConfidence[] = ['mare', 'medie', 'mică', 'conflict'];

// High confidence (prefilled DA): the same CUI, unique on both sides; or, without a CUI match, the same
// name, email and phone with no different CUI. Two of them: medium; one, or a different CUI: low.
export function linkSheetRows(report: LinkNgoHubReport): LinkSheetRow[] {
  const rows: LinkSheetRow[] = [];
  for (const exact of report.exact) {
    rows.push({
      vicId: exact.vicId,
      vicName: exact.vicName,
      vicCui: exact.cui,
      ngohubId: exact.ngohubId,
      ngohubName: exact.ngohubName ?? '',
      ngohubCui: exact.cui,
      reason: 'CUI identic',
      confidence: 'mare',
      decision: 'DA',
    });
  }
  for (const conflict of report.conflicts) {
    for (const hub of conflict.ngohub) {
      rows.push({
        vicId: conflict.vicId,
        vicName: conflict.vicName,
        vicCui: conflict.cui,
        ngohubId: hub.id,
        ngohubName: hub.name ?? '',
        ngohubCui: conflict.cui,
        reason: `CUI identic, dar: ${conflict.reason}`,
        confidence: 'conflict',
        decision: 'NU',
      });
    }
  }
  for (const candidate of report.candidates) {
    const vicCui = candidate.vicTaxId ? normalizeCui(candidate.vicTaxId) : '';
    const hubCui = candidate.ngohubCui ? normalizeCui(candidate.ngohubCui) : '';
    const otherCui = !!vicCui && !!hubCui && vicCui !== hubCui;
    const confidence: LinkConfidence = otherCui
      ? 'mică'
      : candidate.on.length === 3
        ? 'mare'
        : candidate.on.length === 2
          ? 'medie'
          : 'mică';
    rows.push({
      vicId: candidate.vicId,
      vicName: candidate.vicName,
      vicCui,
      ngohubId: candidate.ngohubId,
      ngohubName: candidate.ngohubName ?? '',
      ngohubCui: hubCui,
      reason:
        `${candidate.on.map((field) => FIELD_NAMES[field]).join(', ')} identic` +
        (otherCui ? '; CUI diferit' : ''),
      confidence,
      decision: confidence === 'mare' ? 'DA' : 'NU',
    });
  }
  return rows.sort(
    (a, b) =>
      ORDER.indexOf(a.confidence) - ORDER.indexOf(b.confidence) ||
      a.vicName.localeCompare(b.vicName, 'ro'),
  );
}

export function writeLinkSheet(rows: LinkSheetRow[]): Buffer {
  const sheet = XLSX.utils.json_to_sheet(
    rows.map((row) =>
      Object.fromEntries(
        Object.entries(LINK_COLUMNS).map(([key, title]) => [
          title,
          row[key as keyof LinkSheetRow],
        ]),
      ),
    ),
    { header: Object.values(LINK_COLUMNS) },
  );
  sheet['!cols'] = [8, 40, 12, 10, 40, 12, 36, 10, 14].map((wch) => ({ wch }));
  sheet['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: rows.length, c: Object.keys(LINK_COLUMNS).length - 1 },
    }),
  };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, LINK_SHEET_NAME);
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

export interface LinkDecision {
  row: number; // the Excel row, for the report
  vicId: string;
  ngohubId: number;
}

// The DA rows. A Decizie other than DA, NU or empty is reported and skipped.
export function readLinkDecisions(file: Buffer): {
  decisions: LinkDecision[];
  skipped: { row: number; reason: string }[];
} {
  const workbook = XLSX.read(file, { type: 'buffer' });
  const sheet =
    workbook.Sheets[LINK_SHEET_NAME] ?? workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error('the Excel file has no sheet');
  const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });
  if (records.length && !(LINK_COLUMNS.decision in records[0])) {
    throw new Error(`the sheet has no "${LINK_COLUMNS.decision}" column`);
  }

  const decisions: LinkDecision[] = [];
  const skipped: { row: number; reason: string }[] = [];
  records.forEach((record, index) => {
    const row = index + 2; // row 1 is the header
    const decision = String(record[LINK_COLUMNS.decision] ?? '')
      .trim()
      .toUpperCase();
    if (decision === '' || decision === 'NU') return;
    if (decision !== 'DA') {
      skipped.push({ row, reason: `decizie necunoscută "${decision}"` });
      return;
    }
    const vicId = String(record[LINK_COLUMNS.vicId] ?? '').trim();
    const ngohubId = Number(String(record[LINK_COLUMNS.ngohubId] ?? '').trim());
    if (
      !/^[0-9a-f-]{36}$/i.test(vicId) ||
      !Number.isInteger(ngohubId) ||
      ngohubId <= 0
    ) {
      skipped.push({ row, reason: 'ID VIC sau ID NGO Hub lipsă ori greșit' });
      return;
    }
    decisions.push({ row, vicId, ngohubId });
  });
  return { decisions, skipped };
}

export interface ApplyLinksReport {
  decided: number;
  // Would be linked (dry run) or were linked (--apply)
  linked: { row: number; vicId: string; vicName: string; ngohubId: number }[];
  alreadyLinked: number;
  refused: { row: number; reason: string }[];
  applied: number;
}

// Links the DA rows: each VIC organization once, each NGO Hub organization once, only where still unlinked.
@Injectable()
export class ApplyNgoHubLinksUseCase {
  private readonly logger = new Logger(ApplyNgoHubLinksUseCase.name);

  constructor(private readonly dataSource: DataSource) {}

  async execute(
    decisions: LinkDecision[],
    options: { apply: boolean },
  ): Promise<ApplyLinksReport> {
    const report: ApplyLinksReport = {
      decided: decisions.length,
      linked: [],
      alreadyLinked: 0,
      refused: [],
      applied: 0,
    };
    const count = <T>(values: T[]): Map<T, number> =>
      values.reduce(
        (m, v) => m.set(v, (m.get(v) ?? 0) + 1),
        new Map<T, number>(),
      );
    const perVic = count(decisions.map((d) => d.vicId));
    const perHub = count(decisions.map((d) => d.ngohubId));

    const ids = [...perVic.keys()];
    const vic: { id: string; name: string; ngohubId: number | null }[] =
      ids.length
        ? await this.dataSource.query(
            `SELECT id, name, ngohub_organization_id AS "ngohubId" FROM organization
            WHERE id = ANY($1::uuid[]) AND deleted_on IS NULL`,
            [ids],
          )
        : [];
    const vicById = new Map(vic.map((org) => [org.id, org]));
    const hubIds = [...perHub.keys()];
    const taken: { id: string; ngohubId: number }[] = hubIds.length
      ? await this.dataSource.query(
          `SELECT id, ngohub_organization_id AS "ngohubId" FROM organization
            WHERE ngohub_organization_id = ANY($1::int[]) AND deleted_on IS NULL`,
          [hubIds],
        )
      : [];
    const takenBy = new Map(taken.map((org) => [org.ngohubId, org.id]));

    for (const decision of decisions) {
      const org = vicById.get(decision.vicId);
      const refuse = (reason: string): void => {
        report.refused.push({ row: decision.row, reason });
      };
      if (!org) {
        refuse('ONG-ul VIC nu există (sau a fost șters)');
      } else if (org.ngohubId === decision.ngohubId) {
        report.alreadyLinked++;
      } else if (org.ngohubId != null) {
        refuse(`ONG-ul VIC e legat deja de NGO Hub ${org.ngohubId}`);
      } else if (perVic.get(decision.vicId) > 1) {
        refuse('același ONG VIC are DA pe mai multe rânduri');
      } else if (perHub.get(decision.ngohubId) > 1) {
        refuse(
          `ONG-ul NGO Hub ${decision.ngohubId} are DA pe mai multe rânduri`,
        );
      } else if (takenBy.has(decision.ngohubId)) {
        refuse(
          `ONG-ul NGO Hub ${decision.ngohubId} e legat deja de alt ONG VIC (${takenBy.get(decision.ngohubId)})`,
        );
      } else {
        report.linked.push({
          row: decision.row,
          vicId: org.id,
          vicName: org.name,
          ngohubId: decision.ngohubId,
        });
      }
    }

    if (options.apply && report.linked.length) {
      await this.dataSource.transaction(async (manager) => {
        for (const link of report.linked) {
          // Only where still unlinked: a login with NGO Hub may have linked it since the sheet.
          const [, updated] = await manager.query(
            `UPDATE organization SET ngohub_organization_id = $1
              WHERE id = $2 AND ngohub_organization_id IS NULL AND deleted_on IS NULL`,
            [link.ngohubId, link.vicId],
          );
          report.applied += updated;
        }
      });
      this.logger.log(
        `ngohub:link-orgs:import linked ${report.applied} organizations`,
      );
    }
    return report;
  }
}
