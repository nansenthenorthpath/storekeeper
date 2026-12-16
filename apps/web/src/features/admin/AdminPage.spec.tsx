import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminPage } from './AdminPage';

vi.mock('./WarehousesPanel', () => ({ WarehousesPanel: () => null }));
vi.mock('./ProductsPanel', () => ({ ProductsPanel: () => null }));
vi.mock('./UsersPanel', () => ({ UsersPanel: () => null }));
afterEach(cleanup);

describe('AdminPage tabs', () => {
  it.each(['', '?tab=products', '?tab=users'])('marks exactly one tab as selected at /admin%s', (search) => {
    render(
      <MemoryRouter initialEntries={[`/admin${search}`]}>
        <AdminPage />
      </MemoryRouter>,
    );
    const links = screen.getAllByRole('link');
    expect(links.filter((l) => l.classList.contains('active'))).toHaveLength(1);
    expect(links.filter((l) => l.getAttribute('aria-current') === 'page')).toHaveLength(1);
    expect(links.filter((l) => l.querySelector('.thumb'))).toEqual(links.filter((l) => l.classList.contains('active')));
  });
});
