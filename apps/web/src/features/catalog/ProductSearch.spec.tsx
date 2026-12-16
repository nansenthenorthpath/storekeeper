import { ToastProvider } from '../../shared/ui/Toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { Product } from './api';

vi.mock('./api', () => ({
  useProducts: () => ({ data: [] }),
  findByBarcode: async (code: string) => {
    await new Promise((resolve) => setTimeout(resolve, Number(code.slice(-1)) % 2 ? 1 : 20));
    if (code === '000') {
      const { ApiError } = await import('../../shared/api-client/client');
      throw new ApiError(404, 'NOT_FOUND', 'Barcode not found');
    }
    return { id: code, sku: `SKU-${code}`, name: code, unit: 'PCS', isBatch: false, barcodes: [code] } satisfies Product;
  },
}));

const { ProductSearch } = await import('./ProductSearch');

function setup() {
  const picked: string[] = [];
  render(
    <QueryClientProvider client={new QueryClient()}><ToastProvider>
      <ProductSearch onPick={(p) => picked.push(p.id)} />
    </ToastProvider></QueryClientProvider>,
  );
  return { picked, input: screen.getByLabelText('Product search') as HTMLInputElement };
}

describe('test 9: rapid barcode scans', () => {
  it('adds ten scans typed back to back, in order, with none lost or doubled', async () => {
    const { picked, input } = setup();
    const user = userEvent.setup({ delay: null });
    const codes = Array.from({ length: 10 }, (_, i) => `48200000000${i}`);
    await user.click(input);
    for (const code of codes) await user.keyboard(`${code}{Enter}`);
    await waitFor(() => expect(picked).toHaveLength(10));
    expect(picked).toEqual(codes);
    expect(input.value).toBe('');
  });

  it('shows an unknown barcode without breaking the next scan', async () => {
    const { picked, input } = setup();
    const user = userEvent.setup({ delay: null });
    await user.click(input);
    await user.keyboard('000{Enter}4820000000011{Enter}');
    await waitFor(() => expect(picked).toEqual(['4820000000011']));
    expect(screen.getByRole('alert').textContent).toContain('000');
  });
});
