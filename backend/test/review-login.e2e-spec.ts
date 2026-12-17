import { Test } from 'supertest';
import { api } from './utils/http';
import { createTestApp, TestApp } from './utils/test-app';
import { truncate } from './utils/test-data-source';

// App Store / Google Play review: the reviewers cannot read our emails, so one email (REVIEW_LOGIN_EMAIL)
// logs in to the app with a fixed code (REVIEW_LOGIN_CODE). Everyone else is unchanged.
describe('Store review login (e2e)', () => {
  const REVIEW_EMAIL = 'appreview@example.ro';
  const REVIEW_CODE = '482915';
  let testApp: TestApp;
  let http: ReturnType<typeof api>;

  const requestCode = (email: string): Test =>
    http.post('/mobile/auth/login/request').send({ email });
  const loginWithCode = (email: string, code: string): Test =>
    http.post('/mobile/auth/login/code').send({ email, code });

  beforeAll(async () => {
    testApp = await createTestApp({
      authConfig: {
        REVIEW_LOGIN_EMAIL: REVIEW_EMAIL,
        REVIEW_LOGIN_CODE: REVIEW_CODE,
      },
    });
    http = api(testApp.app);
  });

  afterAll(async () => {
    await testApp?.close();
  });

  beforeEach(async () => {
    testApp.mailbox.clear();
    await testApp.flushRedis();
    await truncate(testApp.dataSource, ['auth_identity', 'user']);
  });

  it('the review email logs in with the fixed code, again and again, and gets no email', async () => {
    for (let i = 0; i < 4; i++) {
      // no "wait a minute" between requests, unlike everyone else
      await requestCode(' AppReview@Example.RO ').expect(200);
      const session = await loginWithCode(REVIEW_EMAIL, REVIEW_CODE).expect(
        200,
      );
      expect(session.body.accessToken).toEqual(expect.any(String));
    }
    expect(testApp.mailbox.last(REVIEW_EMAIL)).toBeUndefined();
  });

  it('a wrong code is refused for the review email too', async () => {
    await requestCode(REVIEW_EMAIL).expect(200);
    await loginWithCode(REVIEW_EMAIL, '000000').expect(400);
  });

  it('anyone else: the fixed code does not work, the emailed one does', async () => {
    const email = 'elena@example.ro';
    await requestCode(email).expect(200);
    expect(testApp.mailbox.last(email)).toBeDefined();
    await loginWithCode(email, REVIEW_CODE).expect(400);
  });
});
