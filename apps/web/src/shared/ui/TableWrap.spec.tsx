import { render, screen } from '@testing-library/react';
import { TableWrap } from './TableWrap';

describe('TableWrap', () => {
  it('is a named region that the keyboard can reach and scroll', () => {
    render(
      <TableWrap label="Stock">
        <table />
      </TableWrap>,
    );
    expect(screen.getByRole('region', { name: 'Stock' }).tabIndex).toBe(0);
  });
});
