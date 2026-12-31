import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { TopBar } from './TopBar';
import { useOverlay } from '@/stores/ui';

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="location">{loc.pathname + loc.search}</output>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <TopBar />
      <Routes>
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  useOverlay.getState().closeAll();
});

describe('TopBar global search', () => {
  it('jumps to the library with ?q= when searching from another page', async () => {
    const user = userEvent.setup();
    renderAt('/tags');

    await user.type(screen.getByLabelText('搜索书签'), 'react');

    await waitFor(
      () => expect(screen.getByTestId('location')).toHaveTextContent('/library/all?q=react'),
      { timeout: 2000 },
    );
  });

  it('keeps the current scope and only rewrites ?q= when already in the library', async () => {
    const user = userEvent.setup();
    renderAt('/library/inbox');

    await user.type(screen.getByLabelText('搜索书签'), 'design');

    await waitFor(
      () => expect(screen.getByTestId('location')).toHaveTextContent('/library/inbox?q=design'),
      { timeout: 2000 },
    );
  });
});

describe('TopBar — command palette discoverability', () => {
  it('exposes a visible trigger for the command palette', async () => {
    const user = userEvent.setup();
    renderAt('/dashboard');
    await user.click(screen.getByRole('button', { name: '打开命令面板' }));
    expect(useOverlay.getState().commandOpen).toBe(true);
  });
});
