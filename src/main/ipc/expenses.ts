import { ipcMain } from 'electron';
import { ExpenseRepository } from '../db/repositories/ExpenseRepository';
import type { ManualLedgerEntryInput } from '../../shared/ledger';

export function registerExpenseHandlers() {
  const repository = new ExpenseRepository();

  ipcMain.handle('expenses:getAll', () => {
    return repository.getAllCombined();
  });

  ipcMain.handle('expenses:create', (_event, data: ManualLedgerEntryInput) => {
    return repository.create(data);
  });

  ipcMain.handle('expenses:update', (_event, id: number, data: ManualLedgerEntryInput) => {
    return repository.update(id, data);
  });

  ipcMain.handle('expenses:delete', (_event, id: number) => {
    return repository.delete(id);
  });
}
