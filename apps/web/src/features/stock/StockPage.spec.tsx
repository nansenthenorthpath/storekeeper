import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StockPage } from './StockPage';

vi.mock('../catalog', () => ({ WarehouseSelect: () => <select aria-label="Warehouse" /> }));
afterEach(cleanup);

const open = (search: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
      <MemoryRouter initialEntries={[`/stock${search}`]}>
        <StockPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('StockPage filters', () => {
  it('does not count the level switch, which sits outside the filter panel', () => {
    open('?status=low');
    expect(screen.getByRole('button', { name: 'Filters' })).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Clear filters' })).not.toBeNull();
  });

  it('draws the sliding thumb under the selected level', () => {
    open('?status=low');
    expect([...document.querySelectorAll('.thumb')].map((thumb) => thumb.parentElement?.textContent)).toEqual(['Low stock']);
  });

  it('counts the filters that are inside the panel', () => {
    open('?status=low&warehouseId=w1&q=tea');
    expect(screen.getByRole('button', { name: 'Filters (2)' })).not.toBeNull();
  });
});
