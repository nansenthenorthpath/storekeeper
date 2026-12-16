import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WarehousesPanel } from './WarehousesPanel';

const cells = vi.hoisted(() =>
  Array.from({ length: 200 }, (_, i) => ({
    id: String(i),
    code: `A-${String(i + 1).padStart(3, '0')}`,
    zone: 'A',
    kind: 'STORAGE',
    isBlocked: false,
  })),
);
vi.mock('../catalog', () => ({
  catalogKeys: { warehouses: ['warehouses'], cells: (id: string) => ['cells', id] },
  useWarehouses: () => ({ data: [{ id: 'w1', name: 'Kyiv', address: 'x', timeZone: 'Europe/Kyiv' }], isLoading: false, error: null }),
  useCells: () => ({ data: cells, isLoading: false, error: null }),
}));
afterEach(cleanup);

const codes = () => screen.queryAllByText(/^A-\d{3}$/).map((cell) => cell.textContent);
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WarehousesPanel />
    </QueryClientProvider>,
  );

describe('cells pagination', () => {
  it('shows the first 10 cells with the range and the total', () => {
    open();
    expect(codes()).toHaveLength(10);
    expect(screen.getByText('1–10 of 200')).not.toBeNull();
  });

  it('moves between pages', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(codes()[0]).toBe('A-011');
    expect(screen.getByText('11–20 of 200')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(codes()[0]).toBe('A-001');
  });

  it('lets the limit be changed, starting again from the first page', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Rows' }), { target: { value: '100' } });
    expect(codes()).toHaveLength(100);
    expect(screen.getByText('1–100 of 200')).not.toBeNull();
  });

  it('goes back to the first page when the search changes', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a cell' }), { target: { value: 'A-1' } });
    expect(codes()[0]).toBe('A-100');
    expect(screen.getByText('1–10 of 100')).not.toBeNull();
  });

  it('cannot go before the first page or past the last', () => {
    open();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Previous' }).disabled).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: 'Rows' }), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Next' }).disabled).toBe(true);
  });
});
