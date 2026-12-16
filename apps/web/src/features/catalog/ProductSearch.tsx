import { useMemo, useRef, useState } from 'react';
import { useToast } from '../../shared/ui/Toast';
import { ApiError } from '../../shared/api-client/client';
import { createScanQueue } from '../../shared/lib/scanner/scan-queue';
import { useDebounced } from '../../shared/lib/use-debounced';
import { findByBarcode, Product, useProducts } from './api';

interface Props {
  onPick: (product: Product) => void;
  placeholder?: string;
}

async function resolveCode(code: string): Promise<Product | null> {
  try {
    return await findByBarcode(code);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export function ProductSearch({ onPick, placeholder = 'Search by name, SKU or barcode + Enter' }: Props) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const q = useDebounced(text.trim());
  const results = useProducts(q, 10);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  const queue = useMemo(
    () =>
      createScanQueue<Product>({
        resolve: resolveCode,
        apply: (product) => onPickRef.current(product),
        onUnknown: (code) => {
          toast({ message: `Unknown barcode: ${code}`, tone: 'danger' });
          const field = input.current;
          if (!field) return;
          field.classList.remove('shake');
          void field.offsetWidth;
          field.classList.add('shake');
        },
      }),
    [toast],
  );

  const pick = (product: Product) => {
    onPickRef.current(product);
    setText('');
    setOpen(false);
  };

  return (
    <div className="search">
      <input
        ref={input}
        value={text}
        placeholder={placeholder}
        aria-label="Product search"
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const code = e.currentTarget.value;
          e.currentTarget.value = '';
          setText('');
          setOpen(false);
          queue.push(code);
        }}
      />
      {open && text.trim() && results.data && results.data.length > 0 && (
        <ul>
          {results.data.map((product) => (
            <li key={product.id}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(product)}>
                <span className="mono">{product.sku}</span> · {product.name}{' '}
                <span className="hint">
                  {product.unit === 'KG' ? 'kg' : 'pcs'}
                  {product.isBatch ? ' · lot tracked' : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
