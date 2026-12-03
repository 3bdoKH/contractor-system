import { getDb, queryAll, runWrite, saveDb } from '../index';
import type { LedgerEntry, ManualLedgerEntryInput } from '../../../shared/ledger';
import { updateManualLedgerEntry } from './manualLedger';

export interface Income extends LedgerEntry {
  type: 'manual' | 'customer_payment';
}

export class IncomeRepository {
  getAllCombined(): Income[] {
    return queryAll<Income>(`
      SELECT 
        'manual' as type,
        id,
        description,
        amount,
        date,
        notes,
        created_at
      FROM incomes

      UNION ALL

      SELECT 
        'customer_payment' as type,
        p.id,
        'دفعة من العميل: ' || c.name || ' (فاتورة: ' || inv.invoice_number || ')' as description,
        p.amount,
        p.date,
        p.notes,
        p.created_at
      FROM payments p
      JOIN invoices inv ON p.invoice_id = inv.id
      JOIN customers c ON inv.customer_id = c.id

      ORDER BY date DESC, created_at DESC
    `);
  }

  create(data: ManualLedgerEntryInput): { id: number } {
    const id = runWrite(
      'INSERT INTO incomes (description, amount, date, notes) VALUES (?, ?, ?, ?)',
      [data.description, data.amount, data.date, data.notes ?? null]
    );
    return { id };
  }

  update(id: number, data: ManualLedgerEntryInput): { success: boolean } {
    return updateManualLedgerEntry('incomes', id, data);
  }

  delete(id: number): { success: boolean } {
    getDb().run('DELETE FROM incomes WHERE id = ?', [id]);
    saveDb();
    return { success: true };
  }
}
