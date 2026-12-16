import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DocumentsPage } from './DocumentsPage';

const useDocuments = vi.hoisted(() => vi.fn());
vi.mock('./api', async (original) => ({ ...(await original<object>()), useDocuments }));
vi.mock('../auth', () => ({ useMe: () => ({ data: { role: 'STOREKEEPER', warehouseIds: ['w1'] } }) }));
vi.mock('../catalog', () => ({ WarehouseSelect: () => <select aria-label="Warehouse" /> }));

const open = (search = '') =>
  render(
    <MemoryRouter initialEntries={[`/documents${search}`]}>
      <DocumentsPage />
    </MemoryRouter>,
  );

beforeEach(() => {
  useDocuments.mockReset();
  useDocuments.mockReturnValue({ data: { pages: [{ items: [] }] }, isLoading: false, error: null, hasNextPage: false });
});
afterEach(cleanup);

describe('DocumentsPage', () => {
  it('asks for 10 rows by default', () => {
    open();
    expect(useDocuments).toHaveBeenLastCalledWith(expect.anything(), 10);
  });

  it('asks for the chosen number of rows', () => {
    open();
    fireEvent.change(screen.getByRole('combobox', { name: 'Rows' }), { target: { value: '100' } });
    expect(useDocuments).toHaveBeenLastCalledWith(expect.anything(), 100);
  });

  it('says how many filters are on', () => {
    open('?type=SHIPMENT&status=DRAFT');
    expect(screen.getByRole('button', { name: 'Filters (2)' })).not.toBeNull();
  });

  it('opens and closes the filters', () => {
    open();
    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('offers to clear filters only when one is on, and clears them all', () => {
    open();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    cleanup();
    open('?type=SHIPMENT&from=2026-12-01');
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]!);
    expect(useDocuments).toHaveBeenLastCalledWith(
      { warehouseId: undefined, type: undefined, status: undefined, from: undefined, to: undefined },
      10,
    );
  });

  it('groups the create actions behind one New document button', () => {
    open();
    const toggle = screen.getByRole('button', { name: 'New document' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });
});
