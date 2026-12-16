import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider, ToastOptions, useToast } from './Toast';

vi.mock('motion/react', async (original) => ({
  ...(await original<object>()),
  AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
}));

let show: (options: ToastOptions) => void;
function Probe() {
  show = useToast();
  return <input aria-label="scan" autoFocus />;
}
const setup = () => render(<ToastProvider><Probe /></ToastProvider>);
const emit = (options: ToastOptions) => act(() => show(options));
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('toasts', () => {
  it('shows a message for 4.5 seconds', () => {
    setup();
    emit({ message: 'Draft saved' });
    wait(4400);
    expect(screen.queryByText('Draft saved')).not.toBeNull();
    wait(200);
    expect(screen.queryByText('Draft saved')).toBeNull();
  });

  it('keeps an error for 6 seconds and announces it as an alert', () => {
    setup();
    emit({ message: 'Невідомий штрихкод', tone: 'danger' });
    wait(5900);
    expect(screen.getByRole('alert').textContent).toContain('Невідомий штрихкод');
    wait(200);
    expect(screen.queryByText('Невідомий штрихкод')).toBeNull();
  });

  it('keeps a toast with undo for 8 seconds and runs the undo once', () => {
    const undo = vi.fn();
    setup();
    emit({ message: 'Рядок видалено', action: { label: 'Повернути', run: undo } });
    wait(7900);
    fireEvent.click(screen.getByRole('button', { name: 'Повернути' }));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Рядок видалено')).toBeNull();
  });

  it('shows an identical message once within 4 seconds and again after', () => {
    setup();
    emit({ message: 'Out of stock звʼязку' });
    emit({ message: 'Out of stock звʼязку' });
    expect(screen.getAllByText('Out of stock звʼязку')).toHaveLength(1);
    wait(4600);
    emit({ message: 'Out of stock звʼязку' });
    expect(screen.getAllByText('Out of stock звʼязку')).toHaveLength(1);
  });

  it('keeps at most two on screen, dropping the oldest', () => {
    setup();
    emit({ message: 'перше' });
    emit({ message: 'друге' });
    emit({ message: 'третє' });
    wait(100);
    expect(screen.queryByText('перше')).toBeNull();
    expect(screen.queryByText('друге')).not.toBeNull();
    expect(screen.queryByText('третє')).not.toBeNull();
  });

  it('never takes focus', () => {
    setup();
    const field = screen.getByLabelText('scan');
    field.focus();
    emit({ message: 'Невідомий штрихкод', tone: 'danger' });
    expect(document.activeElement).toBe(field);
  });
});
