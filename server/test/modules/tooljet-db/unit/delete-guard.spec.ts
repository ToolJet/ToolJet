import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import * as dependents from '@modules/tooljet-db/dependents';
import { assertTableNotInUse, refusalMessage } from '@modules/tooljet-db/delete-guard';

type Dependent = Parameters<typeof refusalMessage>[0][number];
const dependent = (name: string | null, kind: 'app' | 'table' | 'sql' = 'app'): Dependent => ({
  name,
  type: kind === 'table' ? 'table' : 'app',
  mayUse: kind === 'sql',
});

describe('table delete guard', () => {
  describe('refusalMessage', () => {
    it('should list exact dependents, then foreign key tables, then may use ones, each by name', () => {
      const message = refusalMessage(
        [
          dependent('Billing', 'sql'),
          dependent('order_items', 'table'),
          dependent('Orders'),
          dependent('Accounts', 'sql'),
        ],
        4
      );

      expect(message).toBe(
        'Cannot delete this table.\nUsed by:\nOrders\norder_items (foreign key)\nAccounts (may use)\nBilling (may use)'
      );
    });

    it('should name five dependents and count the rest', () => {
      const message = refusalMessage(
        Array.from({ length: 5 }, (_, i) => dependent(`App ${i + 1}`)),
        8
      );

      expect(message).toBe('Cannot delete this table.\nUsed by:\nApp 1\nApp 2\nApp 3\nApp 4\nApp 5\nand 3 more');
    });

    it('should not add a count line for exactly five dependents', () => {
      const message = refusalMessage(
        Array.from({ length: 5 }, (_, i) => dependent(`App ${i + 1}`)),
        5
      );

      expect(message).not.toContain('more');
    });

    it('should call a dependent with no name an unnamed app', () => {
      expect(refusalMessage([dependent(null)], 1)).toBe('Cannot delete this table.\nUsed by:\nUnnamed app');
    });
  });

  describe('assertTableNotInUse', () => {
    const table = { id: '4f3c6d0e-6b6e-4c53-9a3a-0d7a9b0a2f10', tableName: 'orders' };
    const manager = {} as EntityManager;

    afterEach(() => jest.restoreAllMocks());

    it('should resolve when nothing uses the table', async () => {
      jest.spyOn(dependents, 'findTableUsageScope').mockResolvedValue({} as never);
      jest
        .spyOn(dependents, 'findTableDependents')
        .mockResolvedValue({ items: [], summary: { total: 0, exact: 0, mayUse: 0, unhydrated: 3 } });

      await expect(assertTableNotInUse(manager, manager, 'org-id', table)).resolves.toBeUndefined();
    });

    it('should refuse from the true total, not from the length of the listed items', async () => {
      jest.spyOn(dependents, 'findTableUsageScope').mockResolvedValue({} as never);
      jest
        .spyOn(dependents, 'findTableDependents')
        .mockResolvedValue({ items: [], summary: { total: 7, exact: 7, mayUse: 0, unhydrated: 0 } });

      await expect(assertTableNotInUse(manager, manager, 'org-id', table)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should let a failed lookup fail the drop instead of letting it through or hiding the cause', async () => {
      jest.spyOn(dependents, 'findTableUsageScope').mockResolvedValue({} as never);
      jest.spyOn(dependents, 'findTableDependents').mockRejectedValue(new Error('lookup failed'));

      const outcome = assertTableNotInUse(manager, manager, 'org-id', table);

      await expect(outcome).rejects.toThrow('lookup failed');
      await expect(outcome).rejects.not.toBeInstanceOf(BadRequestException);
    });
  });
});
