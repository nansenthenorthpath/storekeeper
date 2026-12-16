import { useCallback, useRef } from 'react';
import type { UseFieldArrayReturn, UseFormReturn } from 'react-hook-form';
import type { ToastOptions } from '../../../shared/ui/Toast';
import type { FormValues } from '../model/document-form';

interface Options {
  form: UseFormReturn<FormValues>;
  lines: UseFieldArrayReturn<FormValues, 'lines'>;
  toast: (options: ToastOptions) => void;
  onRemoved: (id: string) => void;
}

export function useLineRemoval(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  return useCallback((id: string) => {
    const { form, lines, toast, onRemoved } = latest.current;
    const index = lines.fields.findIndex((field) => field.id === id);
    if (index < 0) return;
    const removed = { ...form.getValues(`lines.${index}`) };
    lines.remove(index);
    onRemoved(id);
    toast({
      message: `Removed ${removed.productName}`,
      action: {
        label: 'Undo',
        run: () => {
          const { form: current, lines: list } = latest.current;
          list.insert(Math.min(index, current.getValues('lines').length), removed, { shouldFocus: false });
        },
      },
    });
  }, []);
}
