import type { LedgerKind, ManualLedgerEntryInput } from '../../../shared/ledger';
import { getDb, saveDb } from '../index';

export function updateManualLedgerEntry(table: LedgerKind, id: number, data: ManualLedgerEntryInput): { success: boolean } {
  const description = data.description.trim();
  const date = data.date.trim();
  if (!description || !date || !Number.isFinite(data.amount) || data.amount <= 0) {
    throw new Error('بيانات القيد غير صالحة');
  }

  const db = getDb();
  // The table name is supplied by the repository, never by the renderer.
  db.run(`UPDATE ${table} SET description = ?, amount = ?, date = ?, notes = ? WHERE id = ?`,
    [description, data.amount, date, data.notes?.trim() || null, id]);
  const success = db.getRowsModified() > 0;
  if (success) saveDb();
  return { success };
}
