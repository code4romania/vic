import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route } from 'react-router-dom';
import EditVolunteer from './EditVolunteer';
import { renderPage, t } from '../test/render';
import { ADMIN, api, server } from '../test/server';

const divisions = {
  branch: { id: 'b1', name: 'Nord' },
  department: { id: 'd1', name: 'Logistics' },
  role: { id: 'r1', name: 'Coordinator' },
};

describe('EditVolunteer (#371)', () => {
  it.each([
    { clear: ['Coordinator'], branchId: 'b1', departmentId: 'd1' },
    { clear: ['Nord', 'Logistics', 'Coordinator'], branchId: null, departmentId: null },
  ])(
    'saves cleared divisions as null and keeps the others ($clear)',
    async ({ clear, branchId, departmentId }) => {
      const user = userEvent.setup();
      const volunteer = {
        id: 'v1',
        user: { name: ADMIN.name },
        profile: { email: ADMIN.email, ...divisions },
      };
      let body: unknown;
      server.use(
        http.get(api('/volunteer/v1'), () => HttpResponse.json(volunteer)),
        http.get(api('/listing/structures/:type'), ({ params }) =>
          HttpResponse.json({ items: [divisions[params.type as keyof typeof divisions]] }),
        ),
        http.patch(api('/volunteer/v1'), async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(volunteer);
        }),
      );

      renderPage(<EditVolunteer />, {
        route: '/volunteers/v1/edit',
        path: '/volunteers/:id/edit',
        routes: <Route path="/volunteers/:id" element={<p>volunteer page</p>} />,
      });

      for (const name of clear) {
        await user.click(await screen.findByText(name));
        await user.click(await screen.findByRole('option', { name }));
      }
      await user.click(screen.getByRole('button', { name: t('general:save_changes') }));
      await screen.findByText('volunteer page');
      expect(body).toMatchObject({ email: ADMIN.email, branchId, departmentId, roleId: null });
    },
  );
});
