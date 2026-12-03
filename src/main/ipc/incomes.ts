import { ipcMain } from 'electron';
import { IncomeRepository } from '../db/repositories/IncomeRepository';
import type { ManualLedgerEntryInput } from '../../shared/ledger';

export function registerIncomeHandlers() {
  const repository = new IncomeRepository();

  ipcMain.handle('incomes:getAll', () => {
    return repository.getAllCombined();
  });

  ipcMain.handle('incomes:create', (_event, data: ManualLedgerEntryInput) => {
    return repository.create(data);
  });

  ipcMain.handle('incomes:update', (_event, id: number, data: ManualLedgerEntryInput) => {
    return repository.update(id, data);
  });

  ipcMain.handle('incomes:delete', (_event, id: number) => {
    return repository.delete(id);
  });
}
