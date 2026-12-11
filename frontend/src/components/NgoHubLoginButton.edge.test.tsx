import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Login from '../pages/Login';
import { renderPage, t } from '../test/render';
import { clearNgoHubPromptLogin, markNgoHubPromptLogin } from './NgoHubLoginButton';

const START = 'http://api.test/auth/web/ngohub/start';

// W1: the fresh-login flag after a VIC logout lasts until NGO Hub answers with a login, so an attempt
// that never finishes (Cancel in NGO Hub, a closed tab) does not use it up.
describe('W1: the fresh-login flag after VIC logout', () => {
  const assign = vi.fn();

  beforeEach(() => {
    assign.mockReset();
    localStorage.clear();
    vi.stubGlobal('location', { ...window.location, assign });
    vi.stubEnv('VITE_NGOHUB_ENABLED', 'true');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('survives an attempt that never finishes: the second click still has prompt=login', async () => {
    markNgoHubPromptLogin();
    renderPage(<Login />, { auth: { isAuthenticated: false } });
    const button = screen.getByRole('button', { name: t('login:ngohub') });

    await userEvent.click(button);
    expect(assign).toHaveBeenLastCalledWith(`${START}?prompt=login`);

    // Cancel in NGO Hub brings the browser back to /login.
    await userEvent.click(button);
    expect(assign).toHaveBeenLastCalledWith(`${START}?prompt=login`);
  });

  it('is cleared once NGO Hub logged someone in, so later clicks reuse the NGO Hub session', async () => {
    markNgoHubPromptLogin();
    clearNgoHubPromptLogin();
    renderPage(<Login />, { auth: { isAuthenticated: false } });
    await userEvent.click(screen.getByRole('button', { name: t('login:ngohub') }));
    expect(assign).toHaveBeenLastCalledWith(START);
  });
});
