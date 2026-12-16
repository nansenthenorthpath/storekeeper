import { act, renderHook } from '@testing-library/react';
import { useFieldArray, useForm } from 'react-hook-form';
import type { ToastOptions } from '../../../shared/ui/Toast';
import type { FormValues } from '../model/document-form';
import { useLineRemoval } from './use-line-removal';

const line = (name: string, qty: string) => ({ productId: name, sku: name, productName: name, unit: 'PCS' as const, isBatch: false, cellId: '', targetCellId: '', lotNumber: '', expiresOn: '', qty, price: '0' });

function setup() {
  const toasts: ToastOptions[] = [];
  const toast = (options: ToastOptions) => void toasts.push(options);
  const onRemoved = vi.fn();
  const { result } = renderHook(() => {
    const form = useForm<FormValues>({ defaultValues: { comment: '', reason: '', lines: [line('Tea', '1'), line('Coffee', '2'), line('Salt', '3')] } });
    const lines = useFieldArray({ control: form.control, name: 'lines' });
    const remove = useLineRemoval({ form, lines, toast, onRemoved });
    return { form, lines, remove };
  });
  const remove = (index: number) => act(() => result.current.remove(result.current.lines.fields[index]!.id));
  const state = () => result.current.form.getValues('lines').map((l) => `${l.productName} ${l.qty}`);
  return { toasts, onRemoved, remove, state, result };
}

describe('useLineRemoval', () => {
  it('removes the line and offers Undo naming the product', () => {
    const { toasts, remove, state } = setup();
    remove(1);
    expect(state()).toEqual(['Tea 1', 'Salt 3']);
    expect(toasts.map((t) => [t.message, t.action?.label])).toEqual([['Removed Coffee', 'Undo']]);
  });

  it('puts the line back where it was, with the quantity it had when removed', () => {
    const { toasts, remove, state, result } = setup();
    act(() => result.current.form.setValue('lines.1.qty', '42'));
    remove(1);
    act(() => toasts[0]!.action!.run());
    expect(state()).toEqual(['Tea 1', 'Coffee 42', 'Salt 3']);
  });

  it('puts it at the end when the list has become shorter than its old position', () => {
    const { toasts, remove, state } = setup();
    remove(2);
    remove(1);
    remove(0);
    act(() => toasts[0]!.action!.run());
    expect(state()).toEqual(['Salt 3']);
  });

  it('reports which row went away so its error can be cleared', () => {
    const { onRemoved, remove, result } = setup();
    const id = result.current.lines.fields[0]!.id;
    remove(0);
    expect(onRemoved).toHaveBeenCalledWith(id);
  });
});
