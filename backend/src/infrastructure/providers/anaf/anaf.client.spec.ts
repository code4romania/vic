import { ANAF_TVA_URL, AnafClient } from './anaf.client';

const answer = (body: unknown, status = 200): Promise<Response> =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

const FOUND = {
  date_generale: {
    cui: 48425480,
    denumire: 'ASOCIAȚIA CASA BUNĂ - FILIALA SÂNPETRU',
    adresa: 'JUD. BRAŞOV, COM. SÂNPETRU, STR. PRINCIPALĂ, NR.1',
    stare_inregistrare: 'INREGISTRAT din data 01.07.2023',
    // What ANAF really sends for an association (22 December 2026)
    forma_juridica: 'ALTE FORME JURIDICE',
    forma_organizare: 'ASOCIATIE',
  },
  stare_inactiv: { dataRadiere: '', statusInactivi: false },
  adresa_sediu_social: { sdenumire_Judet: 'BRAŞOV' },
};

describe('AnafClient', () => {
  let client: AnafClient;
  let calls: { url: string; body: unknown }[];

  beforeEach(() => {
    client = new AnafClient();
    calls = [];
  });

  const respondWith = (response: () => Promise<Response>): void => {
    client.fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return response();
    }) as typeof fetch;
  };

  it('asks ANAF for the CUIs and keeps the official data', async () => {
    respondWith(() => answer({ found: [FOUND], notFound: [18547290] }));

    const result = await client.lookup(['48425480', '18547290']);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(ANAF_TVA_URL);
    expect(calls[0].body).toEqual([
      { cui: 48425480, data: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
      { cui: 18547290, data: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    ]);
    expect(result.get('48425480')).toEqual({
      checkedAt: expect.any(String),
      found: true,
      name: 'ASOCIAȚIA CASA BUNĂ - FILIALA SÂNPETRU',
      address: 'JUD. BRAŞOV, COM. SÂNPETRU, STR. PRINCIPALĂ, NR.1',
      county: 'BRAŞOV',
      registrationStatus: 'INREGISTRAT din data 01.07.2023',
      legalForm: 'ASOCIATIE',
      deregisteredOn: null,
      inactive: false,
    });
    expect(result.get('18547290')).toEqual({
      checkedAt: expect.any(String),
      found: false,
    });
  });

  it('keeps when the NGO was deregistered or is inactive', async () => {
    respondWith(() =>
      answer({
        found: [
          {
            ...FOUND,
            stare_inactiv: { dataRadiere: '2024-03-01', statusInactivi: true },
          },
        ],
      }),
    );
    const result = await client.lookup(['48425480']);
    expect(result.get('48425480')).toMatchObject({
      deregisteredOn: '2024-03-01',
      inactive: true,
    });
  });

  it('names a company by its forma_juridica', async () => {
    respondWith(() =>
      answer({
        found: [
          {
            ...FOUND,
            date_generale: {
              ...FOUND.date_generale,
              forma_juridica: 'SOCIETATE COMERCIALĂ CU RĂSPUNDERE LIMITATĂ',
              forma_organizare: 'PERSOANA JURIDICA',
            },
          },
        ],
      }),
    );
    const result = await client.lookup(['48425480']);
    expect(result.get('48425480').legalForm).toBe(
      'SOCIETATE COMERCIALĂ CU RĂSPUNDERE LIMITATĂ',
    );
  });

  it('returns null, never throws, when ANAF fails', async () => {
    respondWith(() => answer({ message: 'down' }, 503));
    await expect(client.lookup(['48425480'])).resolves.toBeNull();

    respondWith(() => Promise.reject(new Error('timeout')));
    await expect(client.lookup(['48425480'])).resolves.toBeNull();

    respondWith(() => answer({ cod: 500 }));
    await expect(client.lookup(['48425480'])).resolves.toBeNull();
  });

  it('does not call ANAF without a valid CUI', async () => {
    respondWith(() => answer({ found: [] }));
    await expect(client.lookup(['', 'RO12'])).resolves.toEqual(new Map());
    expect(calls).toHaveLength(0);
  });
});
