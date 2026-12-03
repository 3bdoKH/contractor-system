export type LedgerKind = 'expenses' | 'incomes';
export type LedgerEntryType = 'manual' | 'supplier_payment' | 'supplier_advance' | 'customer_payment';

export interface ManualLedgerEntryInput {
  description: string;
  amount: number;
  date: string;
  notes?: string | null;
}

export interface LedgerEntry extends ManualLedgerEntryInput {
  id: number;
  type: LedgerEntryType;
  created_at?: string;
}

export interface LedgerFilters {
  query?: string;
  startDate?: string;
  endDate?: string;
}

export interface LedgerReportResult {
  path: string;
  opened: boolean;
}

export const ledgerLabels = {
  expenses: { title: 'المصاريف', manual: 'مصروفات يدوية', payments: 'دفعات الموردين' },
  incomes: { title: 'الإيرادات', manual: 'إيرادات يدوية', payments: 'دفعات العملاء' },
};

export const paymentLabels = {
  supplier_payment: 'دفعة مورد',
  supplier_advance: 'دفعة مقدمة لمورد',
  customer_payment: 'دفعة عميل',
};

export function filterLedgerEntries(entries: LedgerEntry[], filters: LedgerFilters): LedgerEntry[] {
  const { startDate, endDate } = filters;
  const query = filters.query?.toLowerCase() ?? '';
  return entries.filter(entry =>
    (!startDate || entry.date >= startDate) &&
    (!endDate || entry.date <= endDate) &&
    (entry.description.toLowerCase().includes(query) || entry.notes?.toLowerCase().includes(query))
  );
}

export function getLedgerTotals(entries: LedgerEntry[]) {
  let manual = 0;
  let payments = 0;
  for (const entry of entries) {
    if (entry.type === 'manual') manual += entry.amount;
    else payments += entry.amount;
  }
  return { total: manual + payments, manual, payments };
}

export function formatLedgerAmount(amount: number): string {
  return amount.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
}
