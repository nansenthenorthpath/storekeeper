import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { ProductsPanel } from './ProductsPanel';

const count = vi.hoisted(() => ({ value: 0 }));
vi.mock('../catalog', () => ({
  useProducts: () => ({
    data: Array.from({ length: count.value }, (_, i) => ({ id: String(i), sku: `SKU-${i}`, name: 'x', unit: 'PCS', isBatch: false, barcodes: [] })),
    isLoading: false,
    error: null,
  }),
}));
afterEach(cleanup);

const open = (rows: number) => {
  count.value = rows;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProductsPanel />
    </QueryClientProvider>,
  );
};

describe('ProductsPanel list limit', () => {
  it('says so when the server cap is reached instead of presenting it as the total', () => {
    open(100);
    expect(screen.getByText('1–10 of 100+')).not.toBeNull();
    expect(screen.getByText('Only the first 100 products are listed. Search to find others.')).not.toBeNull();
  });

  it('shows the real total below the cap', () => {
    open(30);
    expect(screen.getByText('1–10 of 30')).not.toBeNull();
  });
});
