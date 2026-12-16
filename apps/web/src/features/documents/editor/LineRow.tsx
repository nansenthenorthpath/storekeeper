import { useQuery } from '@tanstack/react-query';
import { forwardRef, memo } from 'react';
import { Controller, useFormState, UseFormReturn, useWatch } from 'react-hook-form';
import { api, call } from '../../../shared/api-client/client';
import { addQty, formatQty, unitLabel } from '../../../shared/lib/quantity';
import type { DocumentType } from '../api';
import { cellOptions } from '../model/cell-options';
import type { FormValues } from '../model/document-form';

interface Cell {
  id: string;
  code: string;
  isBlocked: boolean;
}

interface Props {
  form: UseFormReturn<FormValues>;
  index: number;
  id: string;
  type: DocumentType;
  warehouseId: string;
  cells: readonly Cell[];
  canEdit: boolean;
  problem?: string;
  onRemove: (id: string) => void;
}

function useProductStock(warehouseId: string, productId: string) {
  return useQuery({
    queryKey: ['stock', { warehouseId, productId }],
    queryFn: () => call(api.GET('/api/stock', { params: { query: { warehouseId, productId } } })),
    enabled: Boolean(warehouseId && productId),
    staleTime: 10_000,
  });
}

export const LineRow = memo(
  forwardRef<HTMLTableRowElement, Props>(function LineRow({ form, index, id, type, warehouseId, cells, canEdit, problem, onRemove }, ref) {
    const name = `lines.${index}` as const;
    const [productId, sku, productName, unit, isBatch] = useWatch({
      control: form.control,
      name: [`${name}.productId`, `${name}.sku`, `${name}.productName`, `${name}.unit`, `${name}.isBatch`],
    });
    const { errors } = useFormState({ control: form.control, name });
    const lineError = errors.lines?.[index];
    const stock = useProductStock(warehouseId, productId);
    const item = stock.data?.items[0];
    const includeExpired = type === 'WRITE_OFF';
    const usable = item ? (type === 'WRITE_OFF' ? addQty(item.usable, item.expired) : item.usable) : '0';

    const picker = (field: 'cellId' | 'targetCellId', mode: 'take' | 'put', label: string, empty: string) => (
      <>
        <Controller
          control={form.control}
          name={`${name}.${field}`}
          render={({ field: input }) => (
            <select aria-label={`${label}, line ${index + 1}`} {...input} aria-invalid={Boolean(lineError?.[field])} disabled={!canEdit}>
              <option value="">{empty}</option>
              {cellOptions({ cells, lots: item?.lots ?? [], unit, mode, includeExpired: mode === 'put' || includeExpired, allowBlocked: mode === 'take' && type === 'CELL_MOVE', selected: input.value }).map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.options.map((option) => (
                    <option key={option.value} value={option.value} disabled={option.disabled && option.value !== input.value}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
        />
        {lineError?.[field] && <div className="line-message">{lineError[field]?.message}</div>}
      </>
    );

    return (
      <tr ref={ref} className={problem ? 'line-error' : undefined} data-index={index} data-line-index={index}>
        <td className="row-index" data-label="Line">{index + 1}</td>
        <td className="wide">
          <div className="mono">{sku}</div>
          <div>{productName}</div>
          {problem && <div className="line-message" role="alert">{problem}</div>}
        </td>
        <td className="wide" data-label={type === 'RECEIPT' ? 'Cell' : 'From'}>
          {type === 'RECEIPT' ? picker('cellId', 'put', 'Cell', '—') : picker('cellId', 'take', 'From', type === 'CELL_MOVE' ? '—' : 'auto (FEFO)')}
          {type !== 'RECEIPT' && type !== 'CELL_MOVE' && (
            <div>
              <span className="hint">{stock.isLoading ? '…' : `available ${formatQty(usable)} ${unitLabel(unit)}`}</span>
            </div>
          )}
        </td>
        {type === 'RECEIPT' && (
          <td className="wide" data-label="Lot / expiry">
            {isBatch ? (
              <div className="lot-fields">
                <input placeholder="Lot no." aria-label={`Lot, line ${index + 1}`} {...form.register(`${name}.lotNumber`)} disabled={!canEdit} />
                <input type="date" aria-label={`Expiry date, line ${index + 1}`} {...form.register(`${name}.expiresOn`)} disabled={!canEdit} />
              </div>
            ) : (
              <span className="hint">—</span>
            )}
          </td>
        )}
        {type === 'CELL_MOVE' && (
          <td className="wide" data-label="To">{picker('targetCellId', 'put', 'To', '—')}</td>
        )}
        <td className="num" data-label="Quantity">
          <span className="with-unit">
            <input
              inputMode={unit === 'KG' ? 'decimal' : 'numeric'}
              aria-label={`Quantity, line ${index + 1}`}
              {...form.register(`${name}.qty`)}
              aria-invalid={Boolean(lineError?.qty)}
              className="qty-input"
              disabled={!canEdit}
            />
            {unitLabel(unit)}
          </span>
          {lineError?.qty && <div className="line-message">{lineError.qty.message}</div>}
        </td>
        <td className="num" data-label="Price, UAH">
          <input
            inputMode="decimal"
            aria-label={`Price, line ${index + 1}`}
            {...form.register(`${name}.price`)}
            aria-invalid={Boolean(lineError?.price)}
            className="qty-input"
            disabled={!canEdit}
          />
          {lineError?.price && <div className="line-message">{lineError.price.message}</div>}
        </td>
        <td className="row-remove">
          {canEdit && (
            <button type="button" className="btn btn-icon btn-danger" onClick={() => onRemove(id)} aria-label="Delete line">
              ✕
            </button>
          )}
        </td>
      </tr>
    );
  }),
);
