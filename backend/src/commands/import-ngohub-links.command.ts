import { readFileSync } from 'fs';
import {
  ApplyNgoHubLinksUseCase,
  readLinkDecisions,
} from 'src/usecases/organization/ngohub-link-sheet';
import { runCommand } from './command-runner';

// npm run ngohub:link-orgs:import -- --xlsx proposals.xlsx [--apply]
// Q15 (14 December 2026): links the rows a person marked DA in the sheet `ngohub:link-orgs --xlsx` wrote.
// Without --apply nothing is written: check the report, then run again with --apply.
runCommand('ngohub:link-orgs:import', async (app, args) => {
  const file = args.option('--xlsx');
  if (!file) throw new Error('missing --xlsx <the decided sheet.xlsx>');
  const apply = args.has('--apply');

  const { decisions, skipped } = readLinkDecisions(readFileSync(file));
  const report = await app
    .get(ApplyNgoHubLinksUseCase)
    .execute(decisions, { apply });

  console.log(
    apply
      ? 'ngohub:link-orgs:import'
      : 'ngohub:link-orgs:import DRY RUN (nothing written)',
  );
  console.table({
    'rows marked DA': report.decided,
    [apply ? 'linked now' : 'would be linked']: apply
      ? report.applied
      : report.linked.length,
    'already linked like this (left alone)': report.alreadyLinked,
    'refused (not written)': report.refused.length,
    'rows skipped (decision or ids unreadable)': skipped.length,
  });
  for (const link of report.linked) {
    console.log(
      `  row ${link.row}: ${link.vicName} [${link.vicId}] -> NGO Hub ${link.ngohubId}`,
    );
  }
  for (const { row, reason } of [...report.refused, ...skipped].sort(
    (a, b) => a.row - b.row,
  )) {
    console.log(`  row ${row} not linked: ${reason}`);
  }
});
