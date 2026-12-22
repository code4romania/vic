import { Injectable, Logger } from '@nestjs/common';
import { AnafCheck } from 'src/modules/organization/anaf';

// ANAF's free public web service for taxpayers (v9, February 2025). No key, no captcha; at most
// 100 CUIs a request and 1 request a second.
// https://static.anaf.ro/static/10/Anaf/Informatii_R/Servicii_web/servicii_sincron.html
export const ANAF_TVA_URL =
  'https://webservicesp.anaf.ro/api/PlatitorTvaRest/v9/tva';
const MAX_CUIS = 100;
const MIN_INTERVAL_MS = 1_100;
const TIMEOUT_MS = 8_000;

interface AnafFound {
  date_generale?: {
    cui?: number;
    denumire?: string;
    adresa?: string;
    stare_inregistrare?: string;
    forma_juridica?: string;
    forma_organizare?: string;
  };
  stare_inactiv?: { dataRadiere?: string; statusInactivi?: boolean };
  adresa_sediu_social?: { sdenumire_Judet?: string };
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

// For an NGO ANAF says forma_juridica "ALTE FORME JURIDICE" and forma_organizare "ASOCIATIE" or
// "FUNDATIE": the latter is the useful one. For a company forma_juridica names it ("SOCIETATE
// COMERCIALĂ CU RĂSPUNDERE LIMITATĂ") and forma_organizare is only "PERSOANA JURIDICA".
const GENERIC_FORMS = /^(ALTE FORME JURIDICE|PERSOANA JURIDICA)$/i;
const legalForm = (general: AnafFound['date_generale']): string | undefined => {
  const forms = [text(general.forma_organizare), text(general.forma_juridica)];
  return (
    forms.find((form) => form && !GENERIC_FORMS.test(form)) ??
    forms.find(Boolean)
  );
};

// Today in Romania, yyyy-mm-dd: the date ANAF answers for.
const romanianDate = (now: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Bucharest',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

// Looks CUIs up at ANAF. Never throws: when ANAF is down, slow or answers something else, it logs and
// returns null, and the caller goes on without the data.
@Injectable()
export class AnafClient {
  private readonly logger = new Logger(AnafClient.name);
  // Replaced in specs; the real one otherwise.
  fetchImpl: typeof fetch = (input, init) => fetch(input, init);
  // Requests wait for each other, a little over a second apart (ANAF's limit).
  private queue: Promise<unknown> = Promise.resolve();
  private lastRequestAt = 0;

  // Normalized CUIs (digits only) to what ANAF says; one not in ANAF's register is { found: false }.
  async lookup(cuis: string[]): Promise<Map<string, AnafCheck> | null> {
    const valid = [...new Set(cuis.filter((cui) => /^\d{2,10}$/.test(cui)))];
    if (!valid.length) return new Map();
    const result = new Map<string, AnafCheck>();
    for (let i = 0; i < valid.length; i += MAX_CUIS) {
      const batch = await this.throttled(() =>
        this.request(valid.slice(i, i + MAX_CUIS)),
      );
      if (!batch) return null;
      batch.forEach((check, cui) => result.set(cui, check));
    }
    return result;
  }

  private throttled<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const wait = this.lastRequestAt + MIN_INTERVAL_MS - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      this.lastRequestAt = Date.now();
      return task();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async request(
    cuis: string[],
  ): Promise<Map<string, AnafCheck> | null> {
    const now = new Date();
    const data = romanianDate(now);
    let body: { found?: AnafFound[] };
    try {
      const response = await this.fetchImpl(ANAF_TVA_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(cuis.map((cui) => ({ cui: +cui, data }))),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) return this.fail(`HTTP ${response.status}`);
      body = await response.json();
    } catch (error) {
      return this.fail(`request failed: ${error}`);
    }
    if (!body || !Array.isArray(body.found)) {
      return this.fail('unexpected answer');
    }

    const checkedAt = now.toISOString();
    const result = new Map<string, AnafCheck>(
      cuis.map((cui) => [cui, { checkedAt, found: false }]),
    );
    for (const item of body.found) {
      const general = item?.date_generale;
      const cui = general?.cui != null ? String(general.cui) : null;
      if (!cui || !result.has(cui)) continue;
      result.set(cui, {
        checkedAt,
        found: true,
        name: text(general.denumire),
        address: text(general.adresa),
        county: text(item.adresa_sediu_social?.sdenumire_Judet),
        registrationStatus: text(general.stare_inregistrare),
        legalForm: legalForm(general),
        deregisteredOn: text(item.stare_inactiv?.dataRadiere) ?? null,
        inactive: item.stare_inactiv?.statusInactivi === true,
      });
    }
    return result;
  }

  private fail(reason: string): null {
    this.logger.warn(`ANAF check skipped: ${reason}`);
    return null;
  }
}
