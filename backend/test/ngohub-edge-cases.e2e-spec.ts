import { NgoHubDigestProcessor } from 'src/modules/auth/jobs/ngohub-digest.processor';
import { Response } from 'supertest';
import { AuthExceptionCodes } from 'src/modules/auth/exceptions/exceptions';
import {
  FAKE_NGOHUB_CLIENT_ID,
  FAKE_NGOHUB_CLIENT_SECRET,
  FakeNgoHub,
  FakeNgoHubUser,
  fakeOrganization,
} from './utils/fake-ngohub';
import { api, asWeb, linkSecret, refreshCookie } from './utils/http';
import { createTestApp, TestApp } from './utils/test-app';
import { truncate } from './utils/test-data-source';
import { createTestAuthConfig } from './utils/auth-test-config';
import { NgoHubLogoFetcher } from 'src/usecases/organization/ngohub-logo.fetcher';

const REDIRECT_URI = 'https://vic.test/login/ngohub/callback';
const CUI = '12345678';
// A CUI that passes the check digit, for the cases that go through PATCH /organization.
const VALID_CUI = '18547290';

// Edge cases of "Continue with NGO Hub" (test list of 3 December 2026, part 1). Each test is named after
// its case id. A test whose name starts with DIFFERS asserts what the code does where it is not what the
// list expected; GAP marks behaviour the list calls a problem, pinned as it is today.
describe('Login with NGO Hub: edge cases (e2e)', () => {
  let ngohub: FakeNgoHub;
  let testApp: TestApp;
  let http: ReturnType<typeof api>;
  let phones = 0;

  const flowCookie = (response: Response): string =>
    []
      .concat(response.headers['set-cookie'] ?? [])
      .find((value: string) => value.startsWith('vic_ngohub_flow='))
      ?.split(';')[0];

  const loginAs = async (
    user: FakeNgoHubUser | null,
  ): Promise<Response & { cookie: string }> => {
    ngohub.loginAs = user;
    const start = await http.get('/auth/web/ngohub/start').expect(302);
    const cookie = flowCookie(start);
    const params = await ngohub.authorize(start.headers.location);
    const response = await http
      .post('/auth/web/ngohub/callback')
      .set('Cookie', cookie)
      .send(params);
    return Object.assign(response, { cookie });
  };

  const organization = async (
    fields: {
      taxId?: string | null;
      ngohubId?: number;
      status?: string;
      validated?: boolean;
      name?: string;
      email?: string;
      phone?: string;
    } = {},
  ): Promise<string> =>
    (
      await testApp.dataSource.query(
        `INSERT INTO organization (name, email, phone, status, tax_id, ngohub_organization_id, validated_at)
         VALUES ($1, $2, $3, $4, $5, $6, ${fields.validated === false ? 'NULL' : 'now()'}) RETURNING id`,
        [
          fields.name ?? 'Asociatia VIC',
          fields.email ?? 'org@vic.ro',
          fields.phone ?? '+40700000001',
          fields.status ?? 'active',
          fields.taxId === undefined ? null : fields.taxId,
          fields.ngohubId ?? null,
        ],
      )
    )[0].id;

  const adminProfile = async (
    organizationId: string,
    email: string,
  ): Promise<string> =>
    (
      await testApp.dataSource.query(
        `INSERT INTO "user" (type, name, email, phone, organization_id)
         VALUES ('admin', 'Admin VIC', $1, $2, $3) RETURNING id`,
        [email, `+4071${String(++phones).padStart(7, '0')}`, organizationId],
      )
    )[0].id;

  const admin = async (
    organizationId: string,
    email: string,
    status = 'active',
  ): Promise<{ userId: string; identityId: string }> => {
    const userId = await adminProfile(organizationId, email);
    const [identity] = await testApp.dataSource.query(
      `INSERT INTO auth_identity (user_id, realm, email, status, email_verified_at)
       VALUES ($1, 'web', $2, $3, ${status === 'pending' ? 'NULL' : 'now()'}) RETURNING id`,
      [userId, email, status],
    );
    return { userId, identityId: identity.id };
  };

  const ngohubAdmin = (
    overrides: Partial<FakeNgoHubUser> = {},
  ): FakeNgoHubUser => ({
    sub: '17',
    email: 'ana@ngo.ro',
    name: 'Ana Pop',
    organization: fakeOrganization({ id: 501, cui: `RO ${CUI}` }),
    ...overrides,
  });

  const employee = (overrides: Partial<FakeNgoHubUser> = {}): FakeNgoHubUser =>
    ngohubAdmin({
      organization: fakeOrganization({ id: 501, cui: CUI, role: 'employee' }),
      ...overrides,
    });

  const links = (): Promise<{ subject: string; identity_id: string }[]> =>
    testApp.dataSource.query(
      `SELECT subject, identity_id FROM auth_identity_provider WHERE provider = 'ngohub' ORDER BY subject`,
    );

  const count = async (table: string, where = 'true'): Promise<number> =>
    (
      await testApp.dataSource.query(
        `SELECT count(*)::int AS n FROM "${table}" WHERE ${where}`,
      )
    )[0].n;

  const identityOf = async (
    email: string,
  ): Promise<{ id: string; status: string; user_id: string }> =>
    (
      await testApp.dataSource.query(
        `SELECT id, status, user_id FROM auth_identity WHERE realm = 'web' AND email = $1`,
        [email],
      )
    )[0];

  const organizationRow = async (
    id: string,
  ): Promise<{
    status: string;
    validated: boolean;
    ngohub_organization_id: number;
    tax_id: string;
  }> =>
    (
      await testApp.dataSource.query(
        `SELECT status, validated_at IS NOT NULL AS validated, ngohub_organization_id, tax_id
           FROM organization WHERE id = $1`,
        [id],
      )
    )[0];

  const superAdmin = (email: string, status = 'active'): Promise<unknown> =>
    testApp.dataSource.query(
      `INSERT INTO auth_identity (realm, email, status, email_verified_at, super_admin)
       VALUES ('web', $1, $2, now(), true)`,
      [email, status],
    );

  const errorOf = (response: Response): string => response.body.code_error;

  const waitForHistory = async (): Promise<void> => {
    for (let i = 0; i < 50 && (await count('actions_archive')) === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };

  // The registration form, as in ngohub-login.e2e-spec.ts.
  const form = {
    email: 'contact@ngohub-org.ro',
    phone: '+40712345678',
    address: 'Str. Exemplu 1, Cluj-Napoca',
    website: 'https://ngohub-org.ro',
    firstName: 'Ana',
    lastName: 'Pop',
    adminPhone: '+40711111112',
    acceptedTerms: 'true',
  };

  const register = (
    ticket: string,
    cookie: string,
    fields: Record<string, string> = {},
  ): Promise<Response> => {
    let request = http.post('/auth/web/ngohub/register').set('Cookie', cookie);
    for (const [key, value] of Object.entries({ ...form, ticket, ...fields })) {
      request = request.field(key, value);
    }
    return request;
  };

  const ticketFor = async (
    user: FakeNgoHubUser = ngohubAdmin(),
  ): Promise<{ ticket: string; cookie: string }> => {
    const response = await loginAs(user);
    expect(response.status).toBe(200);
    expect(response.body.registration?.ticket).toBeDefined();
    return {
      ticket: response.body.registration.ticket,
      cookie: response.cookie,
    };
  };

  const sensitiveCode = async (
    accessToken: string,
    email: string,
    action: string,
  ): Promise<string> => {
    testApp.mailbox.clear();
    await testApp.flushRedis();
    await http
      .post('/security/code')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ action })
      .expect(200);
    return testApp.mailbox.last(email).context.code;
  };

  beforeAll(async () => {
    ngohub = await new FakeNgoHub().start();
    testApp = await createTestApp({
      authConfig: {
        NGOHUB_ISSUER: ngohub.issuer,
        NGOHUB_CLIENT_ID: FAKE_NGOHUB_CLIENT_ID,
        NGOHUB_CLIENT_SECRET: FAKE_NGOHUB_CLIENT_SECRET,
        NGOHUB_REDIRECT_URI: REDIRECT_URI,
      },
    });
    http = api(testApp.app);
  });

  afterAll(async () => {
    await testApp?.close();
    await ngohub?.stop();
  });

  beforeEach(async () => {
    ngohub.reset();
    ngohub.redirectUris = [REDIRECT_URI];
    testApp.mailbox.clear();
    await testApp.flushRedis();
    await truncate(testApp.dataSource, [
      'auth_identity',
      'user',
      'organization',
      'actions_archive',
    ]);
  });

  describe('A. a VIC login exists and is not linked yet', () => {
    it('V1: an NGO Hub employee who is already a VIC admin logs in and is linked', async () => {
      const organizationId = await organization({ taxId: CUI });
      const { identityId } = await admin(organizationId, 'ana@ngo.ro');

      const response = await loginAs(employee());
      expect(response.status).toBe(200);
      expect(response.body.accessToken).toBeDefined();
      expect(await links()).toEqual([
        { subject: '17', identity_id: identityId },
      ]);
    });

    it("V2: an old organization without a CUI, whose name and email are not NGO Hub's, refuses (AUTH_016) until its CUI is set", async () => {
      const organizationId = await organization({ taxId: null });
      await admin(organizationId, 'ana@ngo.ro');

      const refused = await loginAs(ngohubAdmin());
      expect(refused.status).toBe(403);
      expect(errorOf(refused)).toBe(AuthExceptionCodes.AUTH_016);
      expect(await links()).toEqual([]);
      expect(
        (await organizationRow(organizationId)).ngohub_organization_id,
      ).toBeNull();

      await testApp.dataSource.query(
        `UPDATE organization SET tax_id = $1 WHERE id = $2`,
        [CUI, organizationId],
      );
      const again = await loginAs(ngohubAdmin());
      expect(again.status).toBe(200);
      expect(await links()).toHaveLength(1);
      expect(
        (await organizationRow(organizationId)).ngohub_organization_id,
      ).toBe(501);
    });

    it('V2: the admin can set the empty CUI themselves (PATCH /organization), then NGO Hub works', async () => {
      const organizationId = await organization({ taxId: null });
      await admin(organizationId, 'ana@ngo.ro');
      const user = ngohubAdmin({
        organization: fakeOrganization({ id: 501, cui: `RO ${VALID_CUI}` }),
      });
      expect(errorOf(await loginAs(user))).toBe(AuthExceptionCodes.AUTH_016);

      const { accessToken } = await asWeb(testApp, http, 'ana@ngo.ro');
      const patched = await http
        .patch('/organization')
        .set('Authorization', `Bearer ${accessToken}`)
        .field('taxId', `RO ${VALID_CUI}`);
      expect(patched.status).toBe(200);
      expect(patched.body.taxId).toBe(VALID_CUI);

      expect((await loginAs(user)).status).toBe(200);
      expect(await links()).toHaveLength(1);
    });

    it.each([
      ['its name, written another way', { name: '  ASOCIAȚIA din  NGO Hub ' }],
      ['its contact email', { email: 'Contact@NGOHub-org.ro' }],
    ])(
      "V2: an old organization without a CUI that has NGO Hub's %s takes NGO Hub's CUI; its admin is linked",
      async (_, fields) => {
        const organizationId = await organization({ taxId: null, ...fields });
        const { identityId } = await admin(organizationId, 'ana@ngo.ro');

        const response = await loginAs(ngohubAdmin());
        expect(response.status).toBe(200);
        expect(await links()).toEqual([
          { subject: '17', identity_id: identityId },
        ]);
        const row = await organizationRow(organizationId);
        expect(row.tax_id).toBe(CUI);
        expect(row.ngohub_organization_id).toBe(501);
      },
    );

    it('V2: the same name, but another VIC organization already has the CUI: AUTH_016, nothing changes', async () => {
      await organization({
        taxId: CUI,
        name: 'Alta',
        email: 'alta@vic.ro',
        phone: '+40700000009',
      });
      const organizationId = await organization({
        taxId: null,
        name: 'Asociatia din NGO Hub',
      });
      await admin(organizationId, 'ana@ngo.ro');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(403);
      expect(errorOf(response)).toBe(AuthExceptionCodes.AUTH_016);
      expect(await links()).toEqual([]);
      expect((await organizationRow(organizationId)).tax_id).toBeNull();
    });

    it('V3: an invited admin who never used the invite logs in with NGO Hub; the old invite link still logs in', async () => {
      const organizationId = await organization({ taxId: CUI });
      await admin(organizationId, 'eu@ngo.ro');
      const me = await asWeb(testApp, http, 'eu@ngo.ro');
      const code = await sensitiveCode(
        me.accessToken,
        'eu@ngo.ro',
        'ADD_ADMIN',
      );
      await http
        .post('/organization/team')
        .set(me.auth)
        .send({
          firstName: 'Ana',
          lastName: 'Pop',
          email: 'ana@ngo.ro',
          phone: '+40722222222',
          code,
        })
        .expect(201);
      const invite = linkSecret(testApp.mailbox.last('ana@ngo.ro'));
      expect((await identityOf('ana@ngo.ro')).status).toBe('pending');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(200);
      expect((await identityOf('ana@ngo.ro')).status).toBe('active');

      // Nothing replaced the invite: it still works as a login.
      const used = await http.post('/auth/login-link').send({ token: invite });
      expect(used.status).toBe(200);
      expect(used.body.user.email).toBe('ana@ngo.ro');
    });

    it('V4: a self-registered NGO whose email was never confirmed: AUTH_003, nothing changes', async () => {
      const organizationId = await organization({
        taxId: CUI,
        status: 'pending',
        validated: false,
      });
      const { identityId } = await admin(
        organizationId,
        'ana@ngo.ro',
        'pending',
      );

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(403);
      expect(errorOf(response)).toBe(AuthExceptionCodes.AUTH_003);
      expect(await links()).toEqual([]);
      const [identity] = await testApp.dataSource.query(
        `SELECT status, email_verified_at FROM auth_identity WHERE id = $1`,
        [identityId],
      );
      expect(identity).toEqual({ status: 'pending', email_verified_at: null });
      expect((await organizationRow(organizationId)).status).toBe('pending');
    });

    it('V5: a confirmed NGO not validated yet is validated when its own admin logs in with NGO Hub; its admins are told', async () => {
      const organizationId = await organization({
        taxId: CUI,
        validated: false,
      });
      await admin(organizationId, 'ana@ngo.ro');
      await admin(organizationId, 'colega@ngo.ro');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(200);
      expect(await links()).toHaveLength(1);
      expect(await organizationRow(organizationId)).toMatchObject({
        validated: true,
        ngohub_organization_id: 501,
      });
      const told = testApp.mailbox.sent.flatMap((mail) => [].concat(mail.to));
      expect(told.sort()).toEqual(['ana@ngo.ro', 'colega@ngo.ro']);
    });

    it('V5, variant: an NGO Hub employee who is its VIC admin logs in, but does not validate it', async () => {
      const organizationId = await organization({
        taxId: CUI,
        validated: false,
      });
      await admin(organizationId, 'ana@ngo.ro');

      expect((await loginAs(employee())).status).toBe(200);
      expect((await organizationRow(organizationId)).validated).toBe(false);
    });

    it('V6: a suspended NGO with a pending admin: AUTH_004, and nothing is written (no link, still pending)', async () => {
      const organizationId = await organization({
        taxId: CUI,
        status: 'suspended',
      });
      const { identityId } = await admin(
        organizationId,
        'ana@ngo.ro',
        'pending',
      );

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(403);
      expect(errorOf(response)).toBe(AuthExceptionCodes.AUTH_004);

      // Refused before the transaction (ngohub-login.usecase.ts, loginExisting).
      expect(await links()).toEqual([]);
      const [identity] = await testApp.dataSource.query(
        `SELECT status, email_verified_at IS NOT NULL AS verified FROM auth_identity WHERE id = $1`,
        [identityId],
      );
      expect(identity).toEqual({ status: 'pending', verified: false });
      expect(
        (await organizationRow(organizationId)).ngohub_organization_id,
      ).toBeNull();
    });

    it('V7 (GAP): the same person with another email in VIC becomes a second admin; the old address gets "it was not us"', async () => {
      const organizationId = await organization({ taxId: CUI });
      await admin(organizationId, 'ana.veche@ngo.ro');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(200);
      expect(
        await count(
          'user',
          `type = 'admin' AND organization_id = '${organizationId}'`,
        ),
      ).toBe(2);
      expect(testApp.mailbox.to('ana.veche@ngo.ro')).toHaveLength(1);
      expect(
        linkSecret(testApp.mailbox.last('ana.veche@ngo.ro')),
      ).toBeDefined();
      const joined = await identityOf('ana@ngo.ro');
      expect(await links()).toEqual([
        { subject: '17', identity_id: joined.id },
      ]);
    });

    it('V7 (GAP), employee variant: AUTH_017, nothing created', async () => {
      const organizationId = await organization({ taxId: CUI });
      await admin(organizationId, 'ana.veche@ngo.ro');

      const response = await loginAs(employee());
      expect(response.status).toBe(403);
      expect(errorOf(response)).toBe(AuthExceptionCodes.AUTH_017);
      expect(await count('user')).toBe(1);
      expect(await count('auth_identity')).toBe(1);
      expect(await links()).toEqual([]);
    });

    it('V8: an admin profile without a login gets one, on the same user row', async () => {
      const organizationId = await organization({ taxId: CUI });
      const userId = await adminProfile(organizationId, 'ana@ngo.ro');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(200);
      expect(await count('user', `email = 'ana@ngo.ro'`)).toBe(1);
      const identity = await identityOf('ana@ngo.ro');
      expect(identity.user_id).toBe(userId);
      expect(await links()).toEqual([
        { subject: '17', identity_id: identity.id },
      ]);
    });

    it('V8, variant: the profile sits in another organization: AUTH_016, nothing created', async () => {
      await organization({ taxId: CUI });
      const other = await organization({
        taxId: '87654321',
        name: 'Alta',
        email: 'alta@vic.ro',
        phone: '+40700000002',
      });
      await adminProfile(other, 'ana@ngo.ro');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(403);
      expect(errorOf(response)).toBe(AuthExceptionCodes.AUTH_016);
      expect(await count('user')).toBe(1);
      expect(await count('auth_identity')).toBe(0);
      expect(await links()).toEqual([]);
    });
  });

  describe('B. linked, then something changes', () => {
    const linkedAdmin = async (): Promise<{
      organizationId: string;
      identityId: string;
      userId: string;
    }> => {
      const organizationId = await organization({ taxId: CUI });
      const ids = await admin(organizationId, 'ana@ngo.ro');
      expect((await loginAs(ngohubAdmin())).status).toBe(200);
      return { organizationId, ...ids };
    };

    it('V9: deleted and re-invited in NGO Hub (new sub, same email and organization): logs in, the link moves', async () => {
      const { identityId } = await linkedAdmin();

      const response = await loginAs(ngohubAdmin({ sub: '99' }));
      expect(response.status).toBe(200);
      expect(response.body.user.email).toBe('ana@ngo.ro');
      expect(await links()).toEqual([
        { subject: '99', identity_id: identityId },
      ]);
      // The link follows whichever account NGO Hub vouches for last (the deleted one cannot log in there).
      const old = await loginAs(ngohubAdmin());
      expect(old.status).toBe(200);
      expect(await links()).toEqual([
        { subject: '17', identity_id: identityId },
      ]);

      const { accessToken } = await asWeb(testApp, http, 'ana@ngo.ro');
      expect(accessToken).toBeDefined();
    });

    it('V9, variant: a new sub with the same email but another NGO Hub organization: AUTH_016, the link stays', async () => {
      const { identityId } = await linkedAdmin();

      const response = await loginAs(
        ngohubAdmin({
          sub: '99',
          organization: fakeOrganization({ id: 777, cui: '18547290' }),
        }),
      );
      expect(response.status).toBe(403);
      expect(errorOf(response)).toBe(AuthExceptionCodes.AUTH_016);
      expect(await links()).toEqual([
        { subject: '17', identity_id: identityId },
      ]);
    });

    it('V10 (Q16): demoted to employee in NGO Hub: still logs in, still a VIC admin; the other admins are told once a day', async () => {
      const { organizationId } = await linkedAdmin();
      await admin(organizationId, 'ion@ngo.ro');
      await admin(organizationId, 'oprit@ngo.ro', 'disabled');
      testApp.mailbox.clear();

      const response = await loginAs(employee());
      expect(response.status).toBe(200);
      expect(response.body.user.email).toBe('ana@ngo.ro');
      await http
        .get('/auth/web/me')
        .set('Authorization', `Bearer ${response.body.accessToken}`)
        .expect(200);
      expect(testApp.mailbox.sent).toHaveLength(1);
      expect([].concat(testApp.mailbox.sent[0].to)).toEqual(['ion@ngo.ro']);
      expect(String(testApp.mailbox.sent[0].subject)).toContain(
        'nu mai este admin în NGO Hub',
      );
      expect(
        await count('user', `email = 'ana@ngo.ro' AND type = 'admin'`),
      ).toBe(1);

      // Logging in again the same day: no second email.
      expect((await loginAs(employee())).status).toBe(200);
      expect(testApp.mailbox.sent).toHaveLength(1);
    });

    it('V10 (Q16), variant: no other admin, the super admins are told; still an admin in NGO Hub, nobody is', async () => {
      await linkedAdmin();
      await superAdmin('sa@vic.ro');
      testApp.mailbox.clear();
      expect((await loginAs(ngohubAdmin())).status).toBe(200);
      expect(testApp.mailbox.sent).toHaveLength(0);

      expect((await loginAs(employee())).status).toBe(200);
      expect(testApp.mailbox.sent).toHaveLength(1);
      expect([].concat(testApp.mailbox.sent[0].to)).toEqual(['sa@vic.ro']);
    });

    it('V11: the VIC session lives on without NGO Hub (refresh and /me)', async () => {
      const organizationId = await organization({ taxId: CUI });
      await admin(organizationId, 'ana@ngo.ro');
      const login = await loginAs(ngohubAdmin());
      const cookie = refreshCookie(login).split(';')[0];
      // NGO Hub forgets the person; VIC never asks it again.
      ngohub.reset();
      const asked = ngohub.authorizeRequests.length;

      const refreshed = await http
        .post('/auth/web/refresh')
        .set('Cookie', cookie)
        .expect(200);
      await http
        .get('/auth/web/me')
        .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
        .expect(200);
      expect(ngohub.authorizeRequests.length).toBe(asked);
    });

    it('V12: "it was not us" disables the joined admin; enabled again, NGO Hub works', async () => {
      const organizationId = await organization({ taxId: CUI });
      await admin(organizationId, 'veche@vic.ro');
      const joined = await loginAs(ngohubAdmin());
      expect(joined.status).toBe(200);
      const joinedCookie = refreshCookie(joined).split(';')[0];
      const secret = linkSecret(testApp.mailbox.last('veche@vic.ro'));

      await http
        .post('/auth/web/ngohub/not-us')
        .send({ token: secret })
        .expect(204);
      expect((await identityOf('ana@ngo.ro')).status).toBe('disabled');
      await http
        .post('/auth/web/refresh')
        .set('Cookie', joinedCookie)
        .expect(401);
      const refused = await loginAs(ngohubAdmin());
      expect(refused.status).toBe(403);
      expect(errorOf(refused)).toBe(AuthExceptionCodes.AUTH_004);

      const other = await asWeb(testApp, http, 'veche@vic.ro');
      const { user_id } = await identityOf('ana@ngo.ro');
      await http
        .patch(`/organization/team/${user_id}/enable`)
        .set(other.auth)
        .expect(204);
      expect((await loginAs(ngohubAdmin())).status).toBe(200);
    });

    it('V13: one "it was not us" link goes to every other admin, a pending one too; it works once', async () => {
      const organizationId = await organization({ taxId: CUI });
      await admin(organizationId, 'activ@vic.ro');
      await admin(organizationId, 'asteapta@vic.ro', 'pending');

      expect((await loginAs(ngohubAdmin())).status).toBe(200);
      const first = linkSecret(testApp.mailbox.last('activ@vic.ro'));
      const second = linkSecret(testApp.mailbox.last('asteapta@vic.ro'));
      expect(second).toBe(first);

      await http
        .post('/auth/web/ngohub/not-us')
        .send({ token: first })
        .expect(204);
      const again = await http
        .post('/auth/web/ngohub/not-us')
        .send({ token: second });
      expect(again.status).toBe(400);
      expect(errorOf(again)).toBe(AuthExceptionCodes.AUTH_005);
    });

    it('V14 (find out): an NGO registered from NGO Hub, then deleted: the same person gets a fresh registration ticket', async () => {
      const { ticket, cookie } = await ticketFor();
      const registered = await register(ticket, cookie);
      expect(registered.status).toBe(200);
      const accessToken = registered.body.accessToken;

      const code = await sensitiveCode(
        accessToken,
        'ana@ngo.ro',
        'DELETE_ORGANIZATION',
      );
      await http
        .post('/security/organization/delete')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ confirmation: 'Asociatia din NGO Hub', code })
        .expect(204);
      expect(await count('organization')).toBe(0);
      expect(await count('auth_identity')).toBe(0);
      expect(await links()).toEqual([]);

      const again = await loginAs(ngohubAdmin());
      expect(again.status).toBe(200);
      expect(again.body.registration?.ticket).toBeDefined();
      expect(
        (await register(again.body.registration.ticket, again.cookie)).status,
      ).toBe(200);
    });
  });

  describe('C. no VIC login yet', () => {
    it('V15: an organization with no other admin: joined, the active super admins get the "it was not us" email, the history has it', async () => {
      const organizationId = await organization({ taxId: CUI });
      await superAdmin('sa@vic.ro');
      await superAdmin('sa.oprit@vic.ro', 'disabled');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(200);
      const sent = testApp.mailbox.sent.flatMap((mail) => [].concat(mail.to));
      expect(sent).toEqual(['sa@vic.ro']);
      await waitForHistory();
      const [history] = await testApp.dataSource.query(
        `SELECT event_name FROM actions_archive`,
      );
      expect(history).toEqual({ event_name: 'NGOHUB_ADMIN_JOINED' });
      expect(
        (await organizationRow(organizationId)).ngohub_organization_id,
      ).toBe(501);
    });

    it('V15, variant: its only admin is disabled: joined, the super admin is told, and the link disables the joined admin', async () => {
      const organizationId = await organization({ taxId: CUI });
      await admin(organizationId, 'oprit@vic.ro', 'disabled');
      await superAdmin('sa@vic.ro');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(200);
      expect(testApp.mailbox.sent).toHaveLength(1);
      expect([].concat(testApp.mailbox.sent[0].to)).toEqual(['sa@vic.ro']);
      const notUs = await http
        .post('/auth/web/ngohub/not-us')
        .send({ token: linkSecret(testApp.mailbox.last('sa@vic.ro')) });
      expect(notUs.status).toBe(204);
      const [joined] = await testApp.dataSource.query(
        `SELECT status FROM auth_identity WHERE email = 'ana@ngo.ro'`,
      );
      expect(joined.status).toBe('disabled');
      await waitForHistory();
      expect(
        await count('actions_archive', `event_name = 'NGOHUB_ADMIN_JOINED'`),
      ).toBe(1);
    });

    it('V15, variant: no other admin and no super admin: joined, nobody to tell (logged)', async () => {
      await organization({ taxId: CUI });
      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(200);
      expect(testApp.mailbox.sent).toHaveLength(0);
    });

    it("V16: someone else's unconfirmed registration holds the CUI: AUTH_021, nothing created, the super admins are told once a day", async () => {
      const organizationId = await organization({
        taxId: CUI,
        status: 'pending',
        validated: false,
      });
      await admin(organizationId, 'altcineva@x.ro', 'pending');
      await superAdmin('sa@vic.ro');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(403);
      expect(errorOf(response)).toBe(AuthExceptionCodes.AUTH_021);
      expect(await count('user', `email = 'ana@ngo.ro'`)).toBe(0);
      expect(await count('auth_identity', `email = 'ana@ngo.ro'`)).toBe(0);
      expect(await links()).toEqual([]);
      expect(testApp.mailbox.sent).toHaveLength(1);
      expect([].concat(testApp.mailbox.sent[0].to)).toEqual(['sa@vic.ro']);
      expect(String(testApp.mailbox.sent[0].subject)).toContain(CUI);
      expect(await count('organization', `status = 'pending'`)).toBe(1);

      // Trying again: the same answer, no second email.
      expect(errorOf(await loginAs(ngohubAdmin()))).toBe(
        AuthExceptionCodes.AUTH_021,
      );
      expect(testApp.mailbox.sent).toHaveLength(1);
    });

    it("V17: someone else's confirmed, unvalidated registration holds the CUI: AUTH_021, not joined, the super admins are told", async () => {
      const organizationId = await organization({
        taxId: CUI,
        validated: false,
      });
      await admin(organizationId, 'altcineva@x.ro');
      await superAdmin('sa@vic.ro');

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(403);
      expect(errorOf(response)).toBe(AuthExceptionCodes.AUTH_021);
      expect(await count('user', `email = 'ana@ngo.ro'`)).toBe(0);
      expect(await count('auth_identity', `email = 'ana@ngo.ro'`)).toBe(0);
      expect(await organizationRow(organizationId)).toMatchObject({
        ngohub_organization_id: null,
        validated: false,
      });
      expect(testApp.mailbox.to('altcineva@x.ro')).toHaveLength(0);
      expect(testApp.mailbox.to('sa@vic.ro')).toHaveLength(1);
    });

    it('V17, after a super admin validates the registration: the NGO Hub admin joins it, and its admin can still say "it was not us"', async () => {
      const organizationId = await organization({
        taxId: CUI,
        validated: false,
      });
      await admin(organizationId, 'altcineva@x.ro');
      expect(errorOf(await loginAs(ngohubAdmin()))).toBe(
        AuthExceptionCodes.AUTH_021,
      );

      await testApp.dataSource.query(
        `UPDATE organization SET validated_at = now() WHERE id = $1`,
        [organizationId],
      );
      expect((await loginAs(ngohubAdmin())).status).toBe(200);
      const secret = linkSecret(testApp.mailbox.last('altcineva@x.ro'));
      await http
        .post('/auth/web/ngohub/not-us')
        .send({ token: secret })
        .expect(204);
      expect((await identityOf('ana@ngo.ro')).status).toBe('disabled');
    });

    it("V17, variant: the NGO Hub admin's own never-migrated profile in an unvalidated NGO: joined and validated", async () => {
      const organizationId = await organization({
        taxId: CUI,
        validated: false,
      });
      await adminProfile(organizationId, 'ana@ngo.ro');

      expect((await loginAs(ngohubAdmin())).status).toBe(200);
      expect((await organizationRow(organizationId)).validated).toBe(true);
    });

    it('digest: the super admins get one email a day listing the NGOs registered through NGO Hub, not those linked later', async () => {
      await superAdmin('sa@vic.ro');
      await superAdmin('oprit@vic.ro', 'disabled');
      const digest = testApp.app.get(NgoHubDigestProcessor);
      expect(await digest.run()).toEqual({ organizations: 0, recipients: 0 });

      const { ticket, cookie } = await ticketFor();
      expect((await register(ticket, cookie)).status).toBe(200);
      // An old VIC NGO linked by an NGO Hub login is not a registration.
      const old = await organization({ taxId: '18547290', name: 'Veche' });
      await admin(old, 'ion@veche.ro');
      expect(
        (
          await loginAs(
            ngohubAdmin({
              sub: '18',
              email: 'ion@veche.ro',
              organization: fakeOrganization({ id: 502, cui: '18547290' }),
            }),
          )
        ).status,
      ).toBe(200);
      expect((await organizationRow(old)).ngohub_organization_id).toBe(502);
      testApp.mailbox.clear();

      expect(await digest.run()).toEqual({ organizations: 1, recipients: 1 });
      expect(testApp.mailbox.sent).toHaveLength(1);
      const [mail] = testApp.mailbox.sent;
      expect([].concat(mail.to)).toEqual(['sa@vic.ro']);
      expect(String(mail.subject)).toContain('NGO Hub: 1');
      expect(JSON.stringify(mail.context)).toContain(CUI);
      expect(JSON.stringify(mail.context)).not.toContain('18547290');

      // The next day: nothing new, no email.
      expect(await digest.run()).toEqual({ organizations: 0, recipients: 0 });
      expect(testApp.mailbox.sent).toHaveLength(1);
    });

    it('V18: a suspended organization, no login: AUTH_004, nothing created', async () => {
      const organizationId = await organization({
        taxId: CUI,
        status: 'suspended',
      });

      const response = await loginAs(ngohubAdmin());
      expect(response.status).toBe(403);
      expect(errorOf(response)).toBe(AuthExceptionCodes.AUTH_004);
      expect(await count('user')).toBe(0);
      expect(await count('auth_identity')).toBe(0);
      expect(
        (await organizationRow(organizationId)).ngohub_organization_id,
      ).toBeNull();
    });

    it("V19: an old NGO without a CUI with the same name refuses NGO Hub's name (ORG_004); another name on the form gets past it", async () => {
      await organization({ taxId: null, name: 'Asociatia din NGO Hub' });

      const { ticket, cookie } = await ticketFor();
      const refused = await register(ticket, cookie);
      expect(refused.status).toBe(409);
      expect(errorOf(refused)).toBe('ORG_004');
      // The name differing only by case is still the same name.
      expect(
        errorOf(
          await register(ticket, cookie, { name: 'ASOCIATIA DIN NGO HUB' }),
        ),
      ).toBe('ORG_004');

      const accepted = await register(ticket, cookie, {
        name: 'Asociatia din NGO Hub Cluj',
      });
      expect(accepted.status).toBe(200);
      const names = await testApp.dataSource.query(
        `SELECT name, tax_id, ngohub_organization_id FROM organization ORDER BY created_on`,
      );
      expect(names[1]).toEqual({
        name: 'Asociatia din NGO Hub Cluj',
        tax_id: CUI,
        ngohub_organization_id: 501,
      });
    });

    it('V19: a name the organization rules refuse (too short) is a 400, not a registration', async () => {
      const { ticket, cookie } = await ticketFor();
      expect((await register(ticket, cookie, { name: 'A' })).status).toBe(400);
      expect(await count('organization')).toBe(0);
    });

    it('V19, variants: the same email or phone blocks too, and changing it on the form gets past it', async () => {
      await organization({ taxId: null, email: form.email });
      let { ticket, cookie } = await ticketFor();
      expect(errorOf(await register(ticket, cookie))).toBe('ORG_004');
      expect(
        (await register(ticket, cookie, { email: 'alt@ngohub-org.ro' })).status,
      ).toBe(200);

      await truncate(testApp.dataSource, [
        'auth_identity',
        'user',
        'organization',
      ]);
      await testApp.flushRedis();
      await organization({ taxId: null, phone: form.phone });
      ({ ticket, cookie } = await ticketFor());
      expect(errorOf(await register(ticket, cookie))).toBe('ORG_004');
      expect(
        (await register(ticket, cookie, { phone: '+40799999999' })).status,
      ).toBe(200);
    });

    it('V20: a second admin registering the same NGO gets ORG_004, then joins with NGO Hub; the first is told', async () => {
      const bob = ngohubAdmin({
        sub: '18',
        email: 'bob@ngo.ro',
        name: 'Bob Ion',
      });
      const first = await ticketFor();
      const second = await ticketFor(bob);

      expect((await register(first.ticket, first.cookie)).status).toBe(200);
      testApp.mailbox.clear();
      const late = await register(second.ticket, second.cookie, {
        firstName: 'Bob',
        lastName: 'Ion',
        adminPhone: '+40711111113',
      });
      expect(late.status).toBe(409);
      expect(errorOf(late)).toBe('ORG_004');

      const joined = await loginAs(bob);
      expect(joined.status).toBe(200);
      expect(joined.body.accessToken).toBeDefined();
      expect(testApp.mailbox.to('ana@ngo.ro')).toHaveLength(1);
    });

    describe('V21 (find out): NGO Hub sends an empty or invalid CUI', () => {
      const withCui = (cui: string, n: number): FakeNgoHubUser =>
        ngohubAdmin({
          sub: `cui-${n}`,
          email: `admin${n}@ngo.ro`,
          organization: fakeOrganization({
            id: 600 + n,
            cui,
            name: `Asociatia ${n}`,
            email: `org${n}@ngo.ro`,
          }),
        });
      const formFor = (n: number): Record<string, string> => ({
        email: `org${n}@ngo.ro`,
        phone: `+4072000000${n}`,
        adminPhone: `+4073000000${n}`,
      });

      it.each([
        ['empty', '', null],
        ['failing the check digit', '123', '123'],
        ['letters', 'abc', 'ABC'],
      ])(
        '%s: the organization is created with the normalized value (none for an empty one)',
        async (_, cui, stored: string | null) => {
          const { ticket, cookie } = await ticketFor(withCui(cui, 1));
          const response = await register(ticket, cookie, formFor(1));
          expect(response.status).toBe(200);
          const [row] = await testApp.dataSource.query(
            `SELECT tax_id FROM organization`,
          );
          expect(row.tax_id).toBe(stored);
        },
      );

      it('a second, different NGO with an empty CUI registers too (stored as NULL, which the unique index skips)', async () => {
        const one = await ticketFor(withCui('', 1));
        expect(
          (await register(one.ticket, one.cookie, formFor(1))).status,
        ).toBe(200);

        const two = await ticketFor(withCui('', 2));
        const response = await register(two.ticket, two.cookie, formFor(2));
        expect(response.status).toBe(200);
        expect(await count('organization')).toBe(2);
      });
    });
  });
});

const BUCKET = 'ngohub-public.s3.eu-central-1.amazonaws.com';
const LOGO_URL = `https://${BUCKET}/logos/1.png?X-Amz-Expires=600&X-Amz-Signature=x`;

// V22 (find out): the presigned logo URL in the ticket can expire before the form is sent (30 minutes).
// A failed download gives no logo (null), it does not throw, so the registration goes on without one:
// register-ngohub-organization.usecase.ts only uploads a logo when the fetcher returned a file.
describe('NgoHubLogoFetcher, when the download fails (V22)', () => {
  let fetcher: NgoHubLogoFetcher;

  beforeEach(() => {
    fetcher = new NgoHubLogoFetcher(
      createTestAuthConfig({ NGOHUB_LOGO_HOSTS: BUCKET }),
    );
  });

  it.each([
    ['403 (expired presigned URL)', 403],
    ['500', 500],
  ])('answers null on %s', async (_, status) => {
    fetcher.fetchImpl = (async () =>
      new Response('<Error>AccessDenied</Error>', {
        status,
        headers: { 'content-type': 'application/xml' },
      })) as typeof fetch;
    await expect(fetcher.fetch(LOGO_URL)).resolves.toBeNull();
  });

  it('answers null on a timeout or a network error, without throwing', async () => {
    fetcher.fetchImpl = (async () => {
      throw new DOMException('The operation was aborted', 'TimeoutError');
    }) as typeof fetch;
    await expect(fetcher.fetch(LOGO_URL)).resolves.toBeNull();

    fetcher.fetchImpl = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await expect(fetcher.fetch(LOGO_URL)).resolves.toBeNull();
  });

  it('answers null when the body breaks off halfway', async () => {
    fetcher.fetchImpl = (async () =>
      new Response(
        new ReadableStream({
          pull(controller): void {
            controller.error(new Error('socket hang up'));
          },
        }),
        { status: 200, headers: { 'content-type': 'image/png' } },
      )) as typeof fetch;
    await expect(fetcher.fetch(LOGO_URL)).resolves.toBeNull();
  });
});
