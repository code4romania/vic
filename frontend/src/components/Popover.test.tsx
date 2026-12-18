import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Popover from './Popover';

describe('Popover (the "⋮" menu)', () => {
  it('moves focus to the first action without scrolling the page (Maria, 2 Dec)', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    render(
      <Popover
        row={{ id: '1' }}
        items={[
          { icon: null, label: 'Vezi', onClick: vi.fn() },
          { icon: null, label: 'Blochează', onClick: vi.fn(), alert: true },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button'));
    const first = await screen.findByRole('button', { name: 'Vezi' });
    await waitFor(() => expect(first).toHaveFocus());
    const calls = focus.mock.contexts
      .map((element, index) => ({ element, options: focus.mock.calls[index][0] }))
      .filter(({ element }) => element === first);
    expect(calls.length).toBeGreaterThan(0);
    calls.forEach(({ options }) => expect(options).toEqual({ preventScroll: true }));
    focus.mockRestore();
  });
});
