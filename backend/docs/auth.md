# Authentication in the VIC backend

How login works once Cognito and NGO Hub are replaced. Written 16 October 2026 from the design and checked against the code as each layer landed (Layers 1 to 3 on 30 October 2026, Layers 4 to 9 by 4 November 2026) (`.scratch/own-auth/issues/`). The full step-by-step is in the Implementation Guide (https://claude.ai/code/artifact/02645619-109a-4538-9358-b61ffb680134); the reasons are in the design doc (https://claude.ai/code/artifact/db39a7ad-1dd1-4ea4-b50f-ebc22ada9a7e). Decisions taken after the design (resolutions R1 to R36) are in `.scratch/own-auth/decisions.md`, which wins where the documents differ; this page follows it.

> **Since VIC 2.0 (#514) there are no passwords.** Admins log in with an emailed link (15 minutes), volunteers with an emailed 6-digit code, both also with Google / Apple; identity statuses are `pending`, `active`, `disabled`. The parts of this page about passwords, set-password, forgot / reset / change password and lockout describe the design before 2.0 and are kept for history until they are rewritten; the code (`src/usecases/auth/`) is the reference. Login with NGO Hub is described in its own section below.

## Overview

The backend checks email and password itself and issues its own tokens through `@nestjs/passport`. The two JWT strategies keep their names (`AUTH_STRATEGIES.WEB`, `AUTH_STRATEGIES.MOBILE`) and still put the same user object on `request.user`, so controllers do not change. They also add `identityId` and `sessionId` (from the `sid` claim), which change-password uses to keep the current session. Web tokens and mobile tokens carry a different audience, so a volunteer's token can never open admin pages.

- Access token: RS256 JWT, 15 minutes, `sub` = identity id, `sid` = the `refresh_token` row id (the session), `aud` = `vic-web` or `vic-mobile`, `iss` = `vic-api`, `kid` for key rotation.
- Refresh token: 32 random bytes, rotated on every use; 7 days on the web in the `vic_refresh` httpOnly cookie (path `/auth/web`), 30 days on mobile in secure storage. Stored as SHA-256.
- Passwords: argon2id (`memoryCost 19456, timeCost 2, parallelism 1`). Rule: 8 to 256 characters with upper case, lower case, a digit and a symbol (`PASSWORD_REGEX` in `src/common/constants/constants.ts`).
- A request is accepted only while the identity is `active`: a disabled identity's tokens, access and refresh, are rejected on its next request. A web admin whose organization is `suspended` is refused at login and by the web strategy (AUTH_004); suspending does not change identity status, so unsuspending restores exactly the admins who were active.
- Super admin routes use `SuperAdminGuard` after the JWT guard. The global `RolesGuard` runs before the controller JWT guards, so `@Roles` cannot be used on these routes.
- Every emailed secret is a link, except Forgot password started in the mobile app (a 6-digit code). The login endpoint never sends email.

## Tables

| Table | Holds | Main columns |
|---|---|---|
| `auth_identity` | one login per email per realm | realm, email, password_hash, status (pending_password / active / disabled), super_admin, email_verified_at, password_set_at, last_login_at, failed_attempts, locked_until, legacy_cognito_username, user_id |
| `auth_token` | one-time links and codes | identity_id, type (verify_email / reset_password / invite), form (link / code), token_hash, expires_at, used_at, replaced_at, attempts, sent_to, sent_by |
| `refresh_token` | one row per logged-in browser or phone | identity_id, token_hash, previous_hash, rotated_at, expires_at, revoked_at, last_used_at, user_agent, ip |
| `auth_identity_provider` | a Google / Facebook / Apple account linked to a mobile login | identity_id, provider, subject (unique with provider), email_at_link |
| `user` (changed) | the profile | `cognito_id` nullable, dropped at day 30 |
| `organization` (changed) | the NGO | status (pending / active / suspended), validated_at, validated_by, tax_id, website, statute_url, suspended_at; `logo` holds an S3 key under `organizations/<id>/` (legacy NGO Hub URLs starting with `http` are passed through unchanged) |

The same migration adds `DISABLE_ADMIN` and `ENABLE_ADMIN` to `actions_archive_event_name_enum` for the Team page.

Indexes: unique `auth_token.token_hash`; partial unique `auth_identity (realm, email) WHERE deleted_on IS NULL`; partial `auth_token (identity_id, type)` for live rows; `refresh_token (identity_id)`, `refresh_token (previous_hash)`; unique `auth_identity_provider (provider, subject)`; `user_type_email_unique ON "user"(type, lower(email)) WHERE deleted_on IS NULL` (replaces `cognito-userType-email-unique`).

## A token's life

A one-time token row is accepted only while live: no `used_at`, no `replaced_at`, not expired. Rules:

- Link = 32 random bytes base64url (43 characters); hash = `HMAC-SHA256(AUTH_TOKEN_KEY, type + ':' + secret)`. Code = 6 digits; hash = `HMAC-SHA256(AUTH_TOKEN_KEY, identityId + ':' + type + ':' + code)`. The secret is never stored or logged. A link hash is bound to its type only, not to the identity (a recorded deviation from the design, which bound links to `identity_id`); codes are bound to the identity.
- Lifetimes: verify_email 24 h; reset_password link 1 h, code 15 min; invite 14 days from the Team page, 30 days from the migration script.
- One live token per identity and type; issuing a new one sets `replaced_at` on the old one. Different types do not cancel each other (the transition link and a Forgot password link both stay live).
- Consuming a reset_password or invite also replaces every other live reset_password and invite row for that identity, so a stray email cannot undo a password someone just chose.
- A code row ends after five wrong attempts. Links need no attempt limit.
- Consumed inside the transaction that applies the change.
- Per identity and type: one new token a minute, five an hour (Redis counters). Send invite: one per 10 minutes, five a day per target.

Refresh (`SessionService.rotate`, confirmed in Layer 3): find the row by hash; it must be live (not revoked, not expired) and its identity `active` and of the asking realm, else AUTH_008. Then one conditional UPDATE moves the hash to `previous_hash`, stores the new hash, extends `expires_at` and sets `rotated_at` and `last_used_at`, only while the row still holds the presented hash. Not found but a `previous_hash` matches: within 10 seconds of `rotated_at` (two tabs or requests crossed, or the UPDATE lost that race) the answer is a new access token **without** a refresh token, and the client keeps the refresh token it already has (only hashes are stored, so the current refresh token cannot be returned); later than that it is a replay: the session is revoked and the answer is AUTH_008. Otherwise AUTH_008.

Lockout (`AuthIdentityFacade`, Layer 2): the fifth wrong password in a row sets `locked_until = now + 15 min` and resets `failed_attempts` to 0, in one SQL statement, so after the lock the user gets five fresh tries. A successful login resets both and sets `last_login_at`.

Emails (`src/modules/auth/constants/auth-emails.ts`, Layer 3): every builder returns the email in Romanian and in English (`copy.ro`, `copy.en`: `subject`, `title`, `subtitle`, `ctaLabel`), plus `ctaLink` and `code`. `AuthMailerService.send(to, email, language)` renders it with `renderMail` (`src/modules/mail/mail-copy.ts`) in one of three modes: the recipient's language (`user.language`) when VIC knows it, otherwise bilingual (Romanian first, English below, subject `RO / EN`, button, fallback line and footer in both languages). A person with no account language yet who asks from an app screen (sign-up code, NGO registration, resend) gets the language of that screen, sent by the apps as `Accept-Language: ro|en` (`requestLanguage` in `src/api/auth/request-client.ts`; a browser's or a phone's own header is ignored). The cutover emails (`auth:migrate`, `announce`) stay bilingual for everyone. The template has optional `{{#if code}}` (the 6-digit code, large), `{{#if english}}` (the English block of a bilingual email) and `{{#if isEnglish}}` blocks; `{{#if}}` on a missing key is safe under strict mode, so an email queued before the languages existed still renders, in Romanian.

Language (`user.language`: `ro`, `en` or null = not chosen yet): returned on `GET /auth/web/me` and `GET /mobile/user/profile`, set with `PATCH /auth/web/language` and `PATCH /mobile/user/language` (`{ language, explicit? }`). `explicit: true` is a choice made in the app's language switcher and replaces the stored value; without it the app only reports the language it detected, which fills an empty account and never overwrites. Push notifications go out per language (`PushNotificationsService.send`, Romanian for an undecided user) and notification emails through `NotificationMailerService` (bilingual for an undecided user). The `UserLanguage` migration set Romanian on every account that had been used (`cognito_id` set, or an active `auth_identity`).

## Endpoints

Web, `/auth/web` (`WebJwtAuthGuard`, public where marked):

| Route | Public | Answers |
|---|---|---|
| `POST login` | yes | 200 tokens + admin user + `vic_refresh` cookie; 409 AUTH_012 (checked first: no web identity but a mobile one), 401 AUTH_001, 403 AUTH_004 (disabled, or NGO suspended), 423 AUTH_002, 403 AUTH_003 |
| `POST social { provider: google\|apple, token }` (#512) | yes | 200 like a magic link (access token + admin, `vic_refresh` cookie) for an existing admin found by the verified email; no login is created and no provider link is kept. 404 AUTH_014 (no admin login), 409 AUTH_012 (a volunteer), 403 AUTH_004, 403 AUTH_003 (NGO sign-up not confirmed), 401 AUTH_013 |
| `POST refresh` | yes | 200 new access token + rotated cookie; 401 AUTH_008 clears it |
| `POST logout` | yes | 204 |
| `POST forgot-password` | yes | 200 always; a reset link |
| `POST resend-verification` | yes | 200 always; resends the NGO confirmation link if the email belongs to an unconfirmed registration |
| `PATCH change-password` | no | 204, other sessions revoked |
| `GET me` | no | the admin with `superAdmin` |

Shared, `/auth` (public): `GET token/:secret` → `{ type, purpose, realm, maskedEmail, organizationName? }` with `purpose` one of `transition`, `invite`, `reset`, `verify_email` (transition = an invite with no `sent_by`, made by the migration script); 400 AUTH_005. `POST token/:secret/resend` (200 always; a fresh link of the same type). `POST set-password { token, password }` (transition, reset and invite links): web realm → session + cookie; mobile realm → `{ realm: 'mobile', email }` and no session, the volunteer logs in in the app. `POST confirm-email { token }`: NGO link → NGO active + session; mobile link → `{ realm: 'mobile', email }`.

Mobile, `/mobile/auth` (`MobileJwtAuthGuard`, public where marked): `register`, `resend-verification` (200 always), `login`, `social { provider, token }` (a migrated volunteer still in `pending_password` is activated by a successful social sign-in), `refresh { refreshToken }`, `logout`, `forgot-password` (a code), `reset-password { email, code, password }`, `change-password`. Every `/mobile/*` route passes the version guard: `x-app-version` below `MOBILE_MIN_VERSION` → 426 AUTH_011. `GET /public/mobile-version` returns `{ minVersion }`.

Built in Layer 7 (checked 30 October 2026): the web, shared and mobile routes above, Swagger at `/api`. The logged-in admin is returned as `AdminProfilePresenter { id, name, email, phone, organizationId, superAdmin }`; `AdminUserPresenter` stays `{ id, name }` because the activity log shows it for other admins. Set-password, confirm-email and social sign-in refuse a disabled login (AUTH_004), so a live link cannot undo a Disable. `POST /mobile/user` takes the email from the login, never from the body.

Built in Layer 8 (checked 2 November 2026): logos are stored as **full public URLs** in the public bucket (deviation from R27: presigning cannot happen in the synchronous presenters); statutes are private keys presigned for a day where shown. A local S3 emulator is used when `AWS_S3_ENDPOINT` is set (with `AWS_S3_PUBLIC_BUCKET` and `AWS_S3_PUBLIC_BASE_URL`); staging and production leave all three unset. Team members without a login show as `no_login`; extra codes ORG_008, ORG_009, ORG_010.

Organizations: `POST /organizations/register` (public, multipart with `logo` and `statute`, address is free text); `PATCH /organization` (every field, multipart). Super admin, `/admin/organizations` (`SuperAdminGuard`): `GET pending-validation`, `PATCH :id/validate`, `PATCH :id/suspend`, `PATCH :id/unsuspend`. Team, `/organization/team`: `GET`, `POST`, `POST :userId/invite`, `PATCH :userId/disable`, `PATCH :userId/enable`. Enable sends no email: an enabled admin who has no password gets one through `POST :userId/invite`.

## Error codes

| Code | Meaning | HTTP |
|---|---|---|
| AUTH_001 | Invalid email or password (also when no password is set yet) | 401 |
| AUTH_002 | Account locked, try later | 423 |
| AUTH_003 | Email not confirmed yet | 403 |
| AUTH_004 | Account disabled (or its NGO suspended) | 403 |
| AUTH_005 | Token or link invalid, expired or already used | 400 |
| AUTH_006 | Too many wrong codes, request a new one | 400 |
| AUTH_007 | Password does not meet the rules | 400 |
| AUTH_008 | Refresh token invalid or reused | 401 |
| AUTH_009 | Email already registered | 409 |
| AUTH_010 | Too many requests for this account | 429 |
| AUTH_011 | App version too old | 426 |
| AUTH_012 | Volunteer account on the web login | 409 |
| AUTH_013 | Social token invalid or email not verified | 401 |
| AUTH_014 | No admin account for this email (web social sign-in) | 404 |
| AUTH_015 | Wrong code (sensitive actions and email change; the app login still answers AUTH_005) | 400 |
| AUTH_016 | NGO Hub: the VIC login belongs to another organization than the NGO Hub account | 403 |
| AUTH_017 | NGO Hub: an employee without a VIC login (ask an admin for an invite) | 403 |
| AUTH_018 | NGO Hub: the VIC login is already linked to another NGO Hub account (of another organization or email, or a race) | 409 |
| AUTH_019 | NGO Hub: the flow failed or expired (state, cookie, token checks, registration ticket) | 401 |
| AUTH_020 | NGO Hub: login with NGO Hub is off (no configuration) or NGO Hub cannot be reached | 404 |
| AUTH_021 | NGO Hub: an unconfirmed or unvalidated VIC registration holds the organization's CUI; the super admins are told | 403 |
| ORG_004 | An organization with the same name, email, phone or tax id exists | 409 |
| ORG_005 | Organization not validated | 403 |
| ORG_007 | Statute missing or not a PDF | 400 |
| ORG_008 | Team: the admin is not in your organization | 403 |
| ORG_009 | Team: invites are only for admins without a password | 400 |
| ORG_010 | Team: you cannot change your own status | 400 |
| MAINTENANCE | API in maintenance mode | 503 |

## Environment variables

| Variable | Meaning |
|---|---|
| `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY` | RSA key pair, PEM, base64 on one line |
| `JWT_KEY_ID` | goes into the `kid` header; bump when rotating keys |
| `JWT_ACCESS_TTL_SECONDS` | 900 |
| `REFRESH_TTL_DAYS_WEB`, `REFRESH_TTL_DAYS_MOBILE` | 7 and 30 |
| `AUTH_TOKEN_KEY` | 32 random bytes, base64; HMAC key for links and codes |
| `WEB_APP_URL` | base of every link in an email |
| `CORS_ORIGINS` | comma-separated origins allowed to send the cookie |
| `MOBILE_MIN_VERSION` | lowest app version the API accepts |
| `MAINTENANCE_MODE` | `true` → 503 `MAINTENANCE` on everything except `GET /public/health` and allow-listed IPs |
| `MAINTENANCE_ALLOWED_IPS` | optional, comma separated; during maintenance these client IPs pass (the smoke-test team). The IP is `req.ip` with `trust proxy` 1: the address the load balancer appended to `X-Forwarded-For`, **not** the first hop, which the client can write itself (deviation from decisions R2, Layer 4) |
| `REDIS_KEY_PREFIX` | optional ioredis `keyPrefix`; empty in production, `test:` in `.env.test` |
| `GOOGLE_CLIENT_IDS`, `APPLE_BUNDLE_ID`, `APPLE_SERVICES_ID` | social token verification (Google audiences: web, iOS and Android client ids; Apple audiences: the bundle id and the web Services ID) |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_WEB_REDIRECT_URI` | optional; App Store 5.1.1(v): the Sign in with Apple key (the .p8, base64 on one line) that exchanges the `authorizationCode` sent with an Apple sign-in for a refresh token (kept AES-GCM encrypted in `auth_identity.apple_refresh_token`, key derived from `AUTH_TOKEN_KEY`) and revokes it when the account (or the NGO, for admins) is deleted. Without the first three nothing is exchanged or revoked |
| `MAIL_CONTACT` | the address shown in emails and policy pages |
| `LEGACY_MOBILE_UNTIL`, `LEGACY_COGNITO_MOBILE_ISSUER`, `LEGACY_COGNITO_MOBILE_CLIENT_ID` | optional; the transition period for the old store app, see below |
| `REVIEW_LOGIN_EMAIL`, `REVIEW_LOGIN_CODE` | optional; the store reviewers' login, see below. Off unless both are set; the code must be 6 digits |

### Store review login

Apple and Google review the app with a login we give them in App Store Connect / Play Console, but they
cannot read the emails with the login code. With `REVIEW_LOGIN_EMAIL` and `REVIEW_LOGIN_CODE` set:

- asking for a code with that email (app only, `POST /mobile/auth/login/request`) stores the fixed code
  instead of a random one, sends no email and skips both rate limits; the answer is the usual one
- the reviewer then logs in with the fixed code as with any code: a wrong one counts an attempt, the fifth
  ends it (ask again), and the login is created on first use like any sign-up
- every other email, and the web, are unchanged; the fixed code works for nobody else
- each time the code is issued the API logs `Store review login code issued (identity <id>)`, never the code

Give the reviewers the email and the code in the review notes. Keep the account in a demo organization, and
unset both settings (or change the code) when no review is pending.

### Old store app (1.0.x) during the transition

Decided 25 Nov 2026: after the launch the old store app keeps working for 30 days, so volunteers who have not
updated yet can still log hours. The old app logs in with Cognito (the pool stays, but sign-ups are closed in
terraform) and sends a Cognito access token. `MobileJwtAuthGuard` tries our own token first and then
`LegacyCognitoMobileStrategy`, which:

- does nothing unless `LEGACY_COGNITO_MOBILE_ISSUER` is set and today is before `LEGACY_MOBILE_UNTIL` (no JWKS
  request for any other token);
- checks the token against the pool's JWKS (`<issuer>/.well-known/jwks.json`), `token_use = access` and, if
  `LEGACY_COGNITO_MOBILE_CLIENT_ID` is set, the app client;
- maps `username` to the migrated identity (`auth_identity.legacy_cognito_username`, realm mobile, not disabled,
  with a profile). Anyone else gets 401, so an account created in Cognito after the cutover cannot get in.

Routes the old app calls that 2.0 removed answer harmlessly: `GET /mobile/contract/pending` an empty page,
`PATCH /mobile/contract/:id/sign|cancel` and `PATCH /mobile/user/personal-data` 410, and the mobile event carries
an empty `tasks` list (the old event screen maps it). Tested on a production copy on 25 Nov 2026 with
Cognito-shaped tokens: profile, organizations, hours (list, counters, create), events (lists, detail, RSVP),
announcements, news, contracts, statistics and push registration answer as the old app expects; an admin's,
an expired or an unknown token gets 401. Old builds send no `x-app-version`, so `MOBILE_MIN_VERSION=2.0.0`
does not stop them. Everything marked LEGACY in the code goes away on day 30 (issue 25).

Removed in Layer 9 (with `src/infrastructure/providers/cognito/`, `src/modules/onghub/` and `@aws-sdk/client-cognito-identity-provider`): `COGNITO_*` (six variables) and `ONG_HUB_API`. `AWS_*` stay for S3; `jwks-rsa` stays for the Apple verifier (R24). Old `.env` files may still list them; they are ignored.

Generate once per environment and keep in the secrets manager:

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out private.pem
openssl rsa -in private.pem -pubout -out public.pem
base64 -w0 private.pem   # JWT_PRIVATE_KEY (macOS: base64 -i private.pem | tr -d '\n')
base64 -w0 public.pem    # JWT_PUBLIC_KEY
openssl rand -base64 32  # AUTH_TOKEN_KEY
```

## Commands

Scripts in `src/commands/`, run with ts-node like the TypeORM scripts; each boots a Nest application context (`command-runner.ts`) so it reuses the services, and exits 1 on any error. Built and run locally in Layer 9 (4 November 2026).

| Script | Does |
|---|---|
| `npm run auth:migrate -- [--dry-run] [--batch-size 500]` | `MigrateIdentitiesUseCase`: every `user` row with `deleted_on IS NULL` becomes an identity in `pending_password` (admins → web, with `legacy_cognito_username`; volunteers → mobile, `email_verified_at = created_on`); a volunteer whose Cognito username is `google_…`, `facebook_…` or `signinwithapple_…` also gets its `auth_identity_provider` link (R35). One transaction per batch; nobody imported disabled. Upsert on (realm, email): a second run creates nothing and queues nothing. Each new identity gets a 30-day invite link with no sender (a transition link, R16) and one held transition email (admin or volunteer text). Two rows with the same lowercased email in one realm: the newest `created_on` is kept, the others are listed. `--dry-run` rolls every batch back and queues nothing. Prints a table of counts |
| `npm run announce -- --release-transition` | go: resumes the held queue `auth-transition-vic`; its limiter sends 10 per second into the mail queue |
| `npm run announce -- --status` | the held queue: paused or not, job counts |
| `npm run announce -- --template <announce\|reminder> --date YYYY-MM-DD [--dry-run]` | T-7 and T-1 emails to the `user` table (`deleted_on IS NULL`, one per `lower(trim(email))`). The plan ships these to `main` in a separate PR before the cutover (R3); for the local proof they live on this branch |
| `npm run announce -- --template back [--dry-run]` | after go: emails every identity not disabled, one per email across realms, at 10 per second, and pushes the same text to every user in `push_tokens` |
| `npm run org:suspend -- <id> [--reason "..."]`, `npm run org:unsuspend -- <id>` | the Layer 8 use cases: while suspended its admins cannot log in and their sessions are revoked; identity status is not changed; the reason is printed |
| `npm run ngohub:link-orgs -- --file <export.json> [--report <file>] [--apply]` | links organizations from before the NGO Hub login to NGO Hub (see Login with NGO Hub); dry run without `--apply` |
| `npm run auth:super-admin -- [<email>] [--remove]` | sets or clears the super admin flag on a web identity (guards read it on every request), then prints the current super admins; with no email it only prints them |

Every `--dry-run` prints the recipient count and the first email as text.

### Held transition emails

`auth:migrate` pauses `auth-transition-vic` globally (in Redis, so no API worker picks a job up) and adds the composed emails after each batch commits, so a job never carries a link whose row was rolled back. Nothing is sent until `announce --release-transition`; on no-go, restoring the snapshot and emptying the queue (`TransitionMailService.drop()`) leaves nobody emailed. The processor (`AuthTransitionProcessor`) hands each job to `MailService.sendEmail`.

### Daily cleanup

`AuthCleanupProcessor` on queue `auth-maintenance-vic`, a repeatable job (`30 3 * * *`) registered on boot (not under `NODE_ENV=test`). It logs one line of counts:

- refresh tokens expired or revoked more than 7 days ago;
- one-time tokens used, replaced or expired more than 90 days ago;
- organizations still `pending` (email never confirmed) after 7 days, with their admin users and identities, one transaction per NGO; then the statute (private bucket) and the logo (public bucket, only when it is one of ours) are deleted from S3; an NGO that cannot be deleted is logged and skipped;
- mobile identities with no user and no confirmed email after 7 days.

## Login with NGO Hub

ADR 0002 has the decisions; `.scratch/ngohub-oidc/` the spec and issues. Off unless all four `NGOHUB_*` settings are set (AUTH_020); the web app shows the button only with `VITE_NGOHUB_ENABLED=true`.

| Variable | Meaning |
|---|---|
| `NGOHUB_ISSUER` | e.g. `https://id-staging.ngohub.ro`; discovery is read from it and must name the same issuer |
| `NGOHUB_CLIENT_ID`, `NGOHUB_CLIENT_SECRET` | from `npm run oidc:register-client` in NGO Hub (first party, scopes `openid email profile organization`) |
| `NGOHUB_REDIRECT_URI` | the web app's `/login/ngohub/callback`, registered exactly at NGO Hub |
| `NGOHUB_LOGO_HOSTS` | hosts a registration may copy the NGO Hub logo from (the NGO Hub bucket), comma separated; empty = never |
| `NGOHUB_REQUEST_PHONE` | `true`: also ask for the `phone` scope, so an admin who joins through NGO Hub gets their NGO Hub phone. Allow the scope on VIC's client in NGO Hub first (`npm run oidc:register-client -- --client-id vic --set-scopes "openid email profile phone organization"`): NGO Hub refuses a scope the client is not allowed (`invalid_scope`), and the login fails |

Logouts are separate. A VIC logout ends the VIC session only; the next "Continuă cu NGO Hub" asks NGO Hub for a fresh login (`prompt=login`). An NGO Hub logout does not end a VIC session: it lasts until it expires (`REFRESH_TTL_DAYS_WEB`) or the admin logs out of VIC. To cut someone off at once, disable them on the Team page.

Routes, `/auth/web/ngohub` (public, rate limited; the `vic_ngohub_flow` cookie lives on this path):

| Route | Does |
|---|---|
| `GET start[?prompt=login]` | sets the flow cookie, 302 to NGO Hub; when off or unreachable, 302 to `/login?ngohub_error=AUTH_0xx` |
| `POST callback { code, state, iss? }` | `NgoHubLoginUseCase`: a session (like the other logins) or `{ registration: { ticket, prefill } }` |
| `POST register` (multipart, optional `logo`) | `RegisterNgoHubOrganizationUseCase` with the ticket: the NGO (active, validated) and its admin, logged in |
| `POST not-us { token }` | `RevokeNgoHubAdminUseCase`: disables the admin who joined, like Disable on the Team page |

Code: `src/modules/auth/services/ngohub/` (OIDC client, registration tickets), `src/usecases/auth/ngohub-login.usecase.ts`, `revoke-ngohub-admin.usecase.ts`, `src/usecases/organization/register-ngohub-organization.usecase.ts`, `ngohub-logo.fetcher.ts`, `link-ngohub-organizations.usecase.ts`. Data: provider `ngohub` in `auth_identity_provider`, `organization.ngohub_organization_id` (unique among live rows), token type `ngohub_revoke`, history events `NGOHUB_ADMIN_JOINED` / `NGOHUB_ADMIN_REVOKED` (migration `NgoHubLink1794470000000`).

Linking organizations from before: in NGO Hub `npm run oidc:export-orgs -- --out orgs.json`, then in VIC `npm run ngohub:link-orgs -- --file orgs.json [--report report.json]` (dry run), review, then again with `--apply`. Only exact normalized CUI matches, unique on both sides, are written.

Tests: `test/utils/fake-ngohub.ts` is a small RS256 provider on 127.0.0.1 with knobs that break one check at a time; specs `ngohub-oidc`, `ngohub-login` (scenarios, registration, "nu am fost noi"), `ngohub-link`, `ngohub-link-orgs`. The five scenarios were also run by hand in Chrome against NGO Hub's real provider (26 November 2026).

## Tests

- Unit: `npm run test` (`*.spec.ts` next to the code; `moduleNameMapper` resolves `src/...` imports). The repository and service specs use a real Postgres, so the local compose database must be up.
- Databases: `test/utils/test-data-source.ts` creates and migrates `vic_test_<jest worker>` (`DATABASE_TEST_NAME`, default `vic_test`) on the local server and refuses any `DATABASE_HOST` other than localhost / 127.0.0.1. One database per worker keeps parallel suites apart.
- End-to-end: `npm run test:e2e`. `test/setup-env.ts` (Jest `setupFiles`) loads `.env`, then `.env.test`, then generates a throwaway RSA key pair and `AUTH_TOKEN_KEY` in memory; no test secret is committed. `test/utils/test-app.ts` boots `AppModule` on the worker's database with the compose Redis (keys prefixed `test:`), `MailService` replaced by `FakeMailService` (tests read links and codes from `mailbox.sent`), and `mintAccessToken(identity, realm)` that creates a real session so the token carries `sid`. `test/harness.e2e-spec.ts` proves the three. Google and Apple are replaced by `test/utils/fake-social.ts` (fixture tokens: `socialToken({ sub, email })`; wrong audience, expired or no subject answer AUTH_013). `testApp.flushRedis()` clears the run's `test:` keys; `asWeb` / `asMobile` in `test/utils/http.ts` log in through the API. Bull queues are prefixed per Jest worker (`BULL_PREFIX=test-bull-<worker>`), so one suite's app never takes another's jobs. Specs (Layer 10, 4 November 2026: 10 suites, 69 tests): `auth-web`, `auth-mobile`, `auth-social`, `realms`, `guards`, `throttle`, `organization-registration` (includes the cleanup of a pending NGO and its S3 files), `team`, `migration` (import → held emails → release → each kind of user signs in → second run changes nothing), `harness`. Coverage of `src/modules/auth` and `src/usecases/auth` from the e2e suite alone: 92 % lines, 91 % functions, 66 % branches. No CI workflow yet: the suite runs locally against the compose Postgres, Redis and S3 emulator.
- Layer 9 specs: `src/usecases/auth/migrate-identities.usecase.spec.ts` (database: admin, volunteer, both, deleted, duplicate, `google_` / `signinwithapple_` links, second run, dry run), `src/modules/auth/jobs/auth-cleanup.processor.spec.ts` (database: one row to go and one to stay per kind), `src/usecases/auth/announce.usecase.spec.ts` (back dry run renders the first email).
- Pre-flight: `scripts/auth-preflight.sql` on a copy of production before the cutover migration, including the count of social Cognito users by provider.
