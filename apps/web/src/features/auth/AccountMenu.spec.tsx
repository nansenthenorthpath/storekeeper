import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { AccountMenu, initials } from './AccountMenu';

afterEach(cleanup);

describe('initials', () => {
  it.each([
    ['Olena Koval', 'OK'],
    ['Storekeeper 1 (kyiv)', 'S1'],
    ['Administrator', 'A'],
    ['  anna   maria  smith ', 'AM'],
    ['', '?'],
  ])('%s', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});

describe('AccountMenu', () => {
  const signOut = vi.fn();
  const open = (name = 'Olena Koval') => {
    MotionGlobalConfig.skipAnimations = true;
    signOut.mockReset();
    render(<MemoryRouter><AccountMenu name={name} role="MANAGER" onSignOut={signOut} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: `Account: ${name}` }));
  };

  it('shows only initials until it is opened', () => {
    render(<MemoryRouter><AccountMenu name="Olena Koval" role="MANAGER" onSignOut={signOut} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Account: Olena Koval' }).textContent).toBe('OK');
    expect(screen.queryByText('Manager')).toBeNull();
  });

  it('shows the name and the role once opened', () => {
    open();
    expect(screen.getByText('Olena Koval')).not.toBeNull();
    expect(screen.getByText('Manager')).not.toBeNull();
  });

  it('signs out from the menu', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape', () => {
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Account: Olena Koval' }).getAttribute('aria-expanded')).toBe('false');
  });
});
