import { contextBridge, ipcRenderer } from 'electron';
import type { Expense } from '../main/db/repositories/ExpenseRepository';
import type { Income } from '../main/db/repositories/IncomeRepository';
import type { LedgerFilters, LedgerReportResult, ManualLedgerEntryInput } from '../shared/ledger';
import type {
  AddSupplierAdvanceData, AddSupplierPaymentData, CreateSupplyInvoiceData, UpdateSupplyInvoiceData,
  Supplier, SupplierDetail, SupplyInvoice, SupplierPayment,
} from '../main/db/repositories/SupplierRepository';

// Type definitions for window.api
export interface Customer {
  id: number;
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
  created_at: string;
  total_invoiced: number;
  total_paid: number;
}

export interface InvoiceItem {
  id: number;
  invoice_id: number;
  merchandise_id?: number;
  custom_name?: string;
  merchandise_name?: string;
  item_name?: string;
  quantity: number;
  unit_price: number;
  unit?: string;
}

export interface Payment {
  id: number;
  invoice_id: number;
  amount: number;
  date: string;
  notes?: string;
  created_at: string;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  customer_id: number;
  date: string;
  total: number;
  total_paid: number;
  notes?: string;
  created_at: string;
  items?: InvoiceItem[];
  payments?: Payment[];
}

export interface CustomerDetail extends Customer {
  invoices: Invoice[];
}

export interface Merchandise {
  id: number;
  name: string;
}

const api = {
  customers: {
    getAll: (): Promise<Customer[]> => ipcRenderer.invoke('customers:getAll'),
    getById: (id: number): Promise<CustomerDetail | null> => ipcRenderer.invoke('customers:getById', id),
    create: (data: { name: string; phone?: string; address?: string; notes?: string }) =>
      ipcRenderer.invoke('customers:create', data),
    update: (id: number, data: { name: string; phone?: string; address?: string; notes?: string }) =>
      ipcRenderer.invoke('customers:update', id, data),
    delete: (id: number) => ipcRenderer.invoke('customers:delete', id),
    search: (query: string): Promise<Customer[]> => ipcRenderer.invoke('customers:search', query),
    addAdvance: (data: { customer_id: number; amount: number; date: string; notes?: string }) =>
      ipcRenderer.invoke('customers:addAdvance', data),
    getAdvances: (customerId: number) => ipcRenderer.invoke('customers:getAdvances', customerId),
    deleteAdvance: (id: number) => ipcRenderer.invoke('customers:deleteAdvance', id),
  },
  invoices: {
    create: (data: {
      customer_id: number;
      date: string;
      notes?: string;
      items: { merchandise_id?: number; custom_name?: string; quantity: number; unit_price: number; unit?: string }[];
    }) => ipcRenderer.invoke('invoices:create', data),
    getByCustomer: (customerId: number): Promise<Invoice[]> =>
      ipcRenderer.invoke('invoices:getByCustomer', customerId),
    getById: (id: number): Promise<Invoice | null> =>
      ipcRenderer.invoke('invoices:getById', id),
    update: (id: number, data: {
      date: string;
      notes?: string;
      items: { merchandise_id?: number; custom_name?: string; quantity: number; unit_price: number; unit?: string }[];
    }) => ipcRenderer.invoke('invoices:update', id, data),
    delete: (id: number) => ipcRenderer.invoke('invoices:delete', id),
  },
  payments: {
    add: (data: { invoice_id: number; amount: number; date: string; notes?: string }) =>
      ipcRenderer.invoke('payments:add', data),
    getByInvoice: (invoiceId: number): Promise<Payment[]> =>
      ipcRenderer.invoke('payments:getByInvoice', invoiceId),
    delete: (id: number) => ipcRenderer.invoke('payments:delete', id),
  },
  merchandise: {
    getAll: (): Promise<Merchandise[]> => ipcRenderer.invoke('merchandise:getAll'),
    getAllWithUnits: () => ipcRenderer.invoke('merchandise:getAllWithUnits'),
    getUnits: (merchandiseId: number) => ipcRenderer.invoke('merchandise:getUnits', merchandiseId),
    create: (data: { name: string; units?: { unit: string; is_default?: boolean }[] }) =>
      ipcRenderer.invoke('merchandise:create', data),
    update: (id: number, data: { name: string }) => ipcRenderer.invoke('merchandise:update', id, data),
    delete: (id: number) => ipcRenderer.invoke('merchandise:delete', id),
    addUnit: (merchandiseId: number, unit: string, isDefault: boolean) =>
      ipcRenderer.invoke('merchandise:addUnit', merchandiseId, unit, isDefault),
    setDefaultUnit: (merchandiseId: number, unitId: number) =>
      ipcRenderer.invoke('merchandise:setDefaultUnit', merchandiseId, unitId),
    deleteUnit: (unitId: number) => ipcRenderer.invoke('merchandise:deleteUnit', unitId),
    setUnits: (merchandiseId: number, units: { unit: string; is_default: boolean; conversion_factor: number }[]) =>
      ipcRenderer.invoke('merchandise:setUnits', merchandiseId, units),
  },
  print: {
    customerReport: (customerId: number, options?: { skipPaid?: boolean; invoiceIds?: number[] }): Promise<string> =>
      ipcRenderer.invoke('print:customerReport', customerId, options),
    supplierReport: (supplierId: number): Promise<string> =>
      ipcRenderer.invoke('print:supplierReport', supplierId),
    expensesReport: (filters?: LedgerFilters): Promise<LedgerReportResult> =>
      ipcRenderer.invoke('print:expensesReport', filters),
    incomesReport: (filters?: LedgerFilters): Promise<LedgerReportResult> =>
      ipcRenderer.invoke('print:incomesReport', filters),
  },
  suppliers: {
    getAll: (): Promise<Supplier[]> => ipcRenderer.invoke('suppliers:getAll'),
    getById: (id: number): Promise<SupplierDetail | null> => ipcRenderer.invoke('suppliers:getById', id),
    create: (data: { name: string; phone?: string; address?: string; notes?: string }) =>
      ipcRenderer.invoke('suppliers:create', data),
    update: (id: number, data: { name: string; phone?: string; address?: string; notes?: string }) =>
      ipcRenderer.invoke('suppliers:update', id, data),
    delete: (id: number) => ipcRenderer.invoke('suppliers:delete', id),
    search: (query: string): Promise<Supplier[]> => ipcRenderer.invoke('suppliers:search', query),
    addAdvance: (data: AddSupplierAdvanceData): Promise<{ id: number; applied_to_existing: number }> =>
      ipcRenderer.invoke('suppliers:addAdvance', data),
    deleteAdvance: (id: number): Promise<{ success: boolean }> => ipcRenderer.invoke('suppliers:deleteAdvance', id),
  },
  supplyInvoices: {
    create: (data: CreateSupplyInvoiceData): Promise<{ id: number; invoice_number: string; advance_applied: number }> =>
      ipcRenderer.invoke('supplyInvoices:create', data),
    update: (supplierId: number, id: number, data: UpdateSupplyInvoiceData): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('supplyInvoices:update', supplierId, id, data),
    getBySupplier: (supplierId: number): Promise<SupplyInvoice[]> => ipcRenderer.invoke('supplyInvoices:getBySupplier', supplierId),
    delete: (id: number) => ipcRenderer.invoke('supplyInvoices:delete', id),
  },
  supplierPayments: {
    add: (data: AddSupplierPaymentData) => ipcRenderer.invoke('supplierPayments:add', data),
    getByInvoice: (invoiceId: number): Promise<SupplierPayment[]> => ipcRenderer.invoke('supplierPayments:getByInvoice', invoiceId),
    delete: (id: number) => ipcRenderer.invoke('supplierPayments:delete', id),
  },
  settings: {
    getAll: (): Promise<Record<string, string>> => ipcRenderer.invoke('settings:getAll'),
    update: (data: Record<string, string>) => ipcRenderer.invoke('settings:update', data),
  },
  inventory: {
    getReport: (filters?: { from?: string; to?: string }) =>
      ipcRenderer.invoke('inventory:getReport', filters),
    printReport: (filters?: { from?: string; to?: string }, titleLabel?: string) =>
      ipcRenderer.invoke('print:inventoryReport', filters, titleLabel),
    getAdjustments: () =>
      ipcRenderer.invoke('inventory:getAdjustments'),
    setAdjustment: (data: { merchandise_id: number; manual_quantity: number | null; manual_price: number | null; notes?: string }) =>
      ipcRenderer.invoke('inventory:setAdjustment', data),
    removeAdjustment: (merchandise_id: number) =>
      ipcRenderer.invoke('inventory:removeAdjustment', merchandise_id),
    resetAllAdjustments: () =>
      ipcRenderer.invoke('inventory:resetAllAdjustments'),
    resetToZero: () =>
      ipcRenderer.invoke('inventory:resetToZero'),
  },
  expenses: {
    getAll: (): Promise<Expense[]> => ipcRenderer.invoke('expenses:getAll'),
    create: (data: ManualLedgerEntryInput) =>
      ipcRenderer.invoke('expenses:create', data),
    update: (id: number, data: ManualLedgerEntryInput): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('expenses:update', id, data),
    delete: (id: number) => ipcRenderer.invoke('expenses:delete', id),
  },
  incomes: {
    getAll: (): Promise<Income[]> => ipcRenderer.invoke('incomes:getAll'),
    create: (data: ManualLedgerEntryInput) =>
      ipcRenderer.invoke('incomes:create', data),
    update: (id: number, data: ManualLedgerEntryInput): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('incomes:update', id, data),
    delete: (id: number) => ipcRenderer.invoke('incomes:delete', id),
  },
  updates: {
    checkNow: () => ipcRenderer.invoke('updates:checkNow'),
    getVersion: (): Promise<string> => ipcRenderer.invoke('updates:getVersion'),
    onStatus: (cb: (payload: { state: string; info?: string }) => void) => {
      ipcRenderer.on('update:status', (_event, payload) => cb(payload));
    },
    removeStatusListener: () => {
      ipcRenderer.removeAllListeners('update:status');
    },
  },
  backup: {
    runNow: (): Promise<{ success: boolean; message: string }> =>
      ipcRenderer.invoke('backup:runNow'),
    exportLocal: (): Promise<{ success: boolean; message: string }> =>
      ipcRenderer.invoke('backup:exportLocal'),
    restoreLocal: (): Promise<{ success: boolean; message: string }> =>
      ipcRenderer.invoke('backup:restoreLocal'),
    getConfig: (): Promise<{
      isCloudConnected: boolean;
      lastRun: string;
      lastCloudRun: string;
      s3Endpoint: string;
      s3BucketName: string;
      s3AccessKeyId: string;
      s3Region: string;
      hasSecretKey: boolean;
    }> => ipcRenderer.invoke('backup:getConfig'),
    saveS3Config: (credentials: { endpoint: string; bucketName: string; accessKeyId: string; secretAccessKey: string; region?: string }): Promise<{ success: boolean; message: string }> =>
      ipcRenderer.invoke('backup:saveS3Config', credentials),
    testS3: (): Promise<{ success: boolean; message: string }> =>
      ipcRenderer.invoke('backup:testS3'),
    disconnectS3: (): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('backup:disconnectS3'),
    listS3Backups: (): Promise<{ success: boolean; files: { key: string; name: string; size: number; lastModified: string }[]; message?: string }> =>
      ipcRenderer.invoke('backup:listS3Backups'),
    restoreFromS3: (key: string): Promise<{ success: boolean; message: string }> =>
      ipcRenderer.invoke('backup:restoreFromS3', key),
  },
};

contextBridge.exposeInMainWorld('api', api);

