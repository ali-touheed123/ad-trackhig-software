import { describe, expect, it } from 'vitest';
import { formatMoney, hasPermission } from './index.js';

describe('shared helpers', () => {
  it('formats integer minor units without floats', () => {
    expect(formatMoney(12550, 'USD')).toBe('$125.50');
    expect(formatMoney(0, 'USD')).toBe('$0.00');
  });

  it('enforces role permissions from central map', () => {
    expect(hasPermission('owner', 'finance:write')).toBe(true);
    expect(hasPermission('manager', 'finance:write')).toBe(false);
    expect(hasPermission('sub_publisher', 'partner:payments')).toBe(false);
  });
});
