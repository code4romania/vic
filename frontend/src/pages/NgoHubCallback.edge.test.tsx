import React from 'react';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route } from 'react-router-dom';
import NgoHubCallback from './NgoHubCallback';
import { LocationProbe, renderPage, t } from '../test/render';
import { api, businessError, server } from '../test/server';
import { markNgoHubPromptLogin } from '../components/NgoHubLoginButton';

const render = (route: string) =>
  renderPage(<NgoHubCallback />, {
    route,
    path: '/login/ngohub/callback',
    auth: { isAuthenticated: false },
    routes: <Route path="/login" element={<LocationProbe />} />,
  });

describe('NGO Hub callback edge cases', () => {
  // W2 is covered by NgoHubCallback.test.tsx ("a cancel in NGO Hub goes back to the login page ...").
  // This pins that a refusal (restricted account, no organization) looks exactly like it.
  it('W2: access_denied from a refusal is indistinguishable from Cancel: /login, no message', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(api('/auth/web/ngohub/callback'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({});
      }),
    );
    render('/login/ngohub/callback?error=access_denied&error_description=account_inactive&state=s');
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/login$/);
    expect(screen.queryByText(t('ngohub:callback.failed_title'))).toBeNull();
    expect(bodies).toEqual([]);
  });

  it('W3: opened without a code (back button) shows AUTH_019 with a retry button, no API call', async () => {
    vi.stubEnv('VITE_NGOHUB_ENABLED', 'true');
    const bodies: unknown[] = [];
    server.use(
      http.post(api('/auth/web/ngohub/callback'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({});
      }),
    );
    render('/login/ngohub/callback');
    expect(await screen.findByText(t('auth:errors.AUTH_019'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('ngohub:callback.retry') })).toBeInTheDocument();
    expect(bodies).toEqual([]);
    vi.unstubAllEnvs();
  });

  it('W3: with a state but no code, the same', async () => {
    render('/login/ngohub/callback?state=s');
    expect(await screen.findByText(t('auth:errors.AUTH_019'))).toBeInTheDocument();
  });

  it('W1: a code from NGO Hub clears the fresh-login flag, even when VIC refuses the login', async () => {
    markNgoHubPromptLogin();
    server.use(http.post(api('/auth/web/ngohub/callback'), () => businessError(403, 'AUTH_017')));
    render('/login/ngohub/callback?code=c&state=s');
    await screen.findByText(t('auth:errors.AUTH_017'));
    expect(localStorage.getItem('vic_ngohub_prompt_login')).toBeNull();
  });

  it('W1: a cancel in NGO Hub keeps the fresh-login flag for the next click', async () => {
    markNgoHubPromptLogin();
    render('/login/ngohub/callback?error=access_denied&state=s');
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/login$/);
    expect(localStorage.getItem('vic_ngohub_prompt_login')).toBe('1');
  });

  it('AUTH_021: an unvalidated registration holds the CUI: the page says the VIC team will check it', async () => {
    server.use(http.post(api('/auth/web/ngohub/callback'), () => businessError(403, 'AUTH_021')));
    render('/login/ngohub/callback?code=c&state=s');
    expect(await screen.findByText(t('auth:errors.AUTH_021'))).toBeInTheDocument();
  });
});
