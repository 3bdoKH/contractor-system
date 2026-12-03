import { getDb, queryAll, queryOne, runWrite, saveDb } from '../index';

export interface Supplier {
  id: number;
  name: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  created_at?: string;
  total_invoiced?: number;
  total_paid?: number;
}

export interface SupplyInvoiceItem {
  id: number;
  supply_invoice_id: number;
  merchandise_id?: number | null;
  custom_name?: string | null;
  merchandise_name?: string | null;
  quantity: number;
  unit_price: number;
  unit?: string | null;
}

export interface SupplierPayment {
  id: number;
  supply_invoice_id: number;
  amount: number;
  date: string;
  notes?: string | null;
  created_at?: string;
  advance_id?: number | null;
}

export interface SupplyInvoice {
  id: number;
  invoice_number: string;
  supplier_id: number;
  date: string;
  total: number;
  total_paid: number;
  notes?: string | null;
  created_at?: string;
  items?: SupplyInvoiceItem[];
  payments?: SupplierPayment[];
}

export interface SupplierDetail extends Supplier {
  invoices: SupplyInvoice[];
  advances: SupplierAdvance[];
  advance_balance: number;
}

export interface UpdateSupplyInvoiceData {
  date: string;
  notes?: string;
  items: {
    merchandise_id?: number | null;
    custom_name?: string | null;
    quantity: number;
    unit_price: number;
    unit?: string | null;
  }[];
}

export interface CreateSupplyInvoiceData extends UpdateSupplyInvoiceData {
  supplier_id: number;
}

export interface AddSupplierAdvanceData {
  supplier_id: number;
  amount: number;
  date: string;
  notes?: string;
}

interface SupplierAdvance extends AddSupplierAdvanceData {
  id: number;
  used_amount: number;
}

export interface AddSupplierPaymentData {
  supply_invoice_id: number;
  amount: number;
  date: string;
  notes?: string;
}

// Ignore residuals from arithmetic on SQLite REAL amounts.
const AMOUNT_TOLERANCE = 1e-9;

function writeTransaction<T>(write: () => T): T {
  const db = getDb();
  db.run('BEGIN');
  let result: T;
  try {
    result = write();
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }
  saveDb();
  return result;
}

const BALANCE_SELECT = `
  SELECT
    s.*,
    COALESCE(SUM(si.total), 0) as total_invoiced,
    COALESCE((
      SELECT SUM(sp.amount)
      FROM supplier_payments sp
      JOIN supply_invoices siv ON sp.supply_invoice_id = siv.id
      WHERE siv.supplier_id = s.id
    ), 0) as total_paid
  FROM suppliers s
  LEFT JOIN supply_invoices si ON si.supplier_id = s.id
`;

export class SupplierRepository {
  // ─── Suppliers ────────────────────────────────────────────────

  getAll(): Supplier[] {
    return queryAll<Supplier>(`
      ${BALANCE_SELECT}
      GROUP BY s.id
      ORDER BY s.name
    `);
  }

  getById(id: number): SupplierDetail | null {
    const supplier = queryOne<Supplier>(`
      ${BALANCE_SELECT}
      WHERE s.id = ?
      GROUP BY s.id
    `, [id]);

    if (!supplier) return null;

    const advances = this.getAdvances(id).reverse();
    const advanceBalance = advances.reduce((sum, advance) => {
      const available = advance.amount - advance.used_amount;
      return sum + (available > AMOUNT_TOLERANCE ? available : 0);
    }, 0);
    return { ...supplier, invoices: this.getInvoicesBySupplier(id), advances, advance_balance: advanceBalance };
  }

  create(data: { name: string; phone?: string | null; address?: string | null; notes?: string | null }): { id: number } {
    const id = runWrite(
      'INSERT INTO suppliers (name, phone, address, notes) VALUES (?, ?, ?, ?)',
      [data.name, data.phone ?? null, data.address ?? null, data.notes ?? null]
    );
    return { id };
  }

  update(id: number, data: { name: string; phone?: string | null; address?: string | null; notes?: string | null }): { success: boolean } {
    getDb().run(
      'UPDATE suppliers SET name = ?, phone = ?, address = ?, notes = ? WHERE id = ?',
      [data.name, data.phone ?? null, data.address ?? null, data.notes ?? null, id]
    );
    saveDb();
    return { success: true };
  }

  delete(id: number): { success: boolean } {
    return writeTransaction(() => {
      const db = getDb();
      db.run('DELETE FROM supplier_payments WHERE supply_invoice_id IN (SELECT id FROM supply_invoices WHERE supplier_id = ?)', [id]);
      db.run('DELETE FROM supply_invoice_items WHERE supply_invoice_id IN (SELECT id FROM supply_invoices WHERE supplier_id = ?)', [id]);
      db.run('DELETE FROM supply_invoices WHERE supplier_id = ?', [id]);
      db.run('DELETE FROM supplier_advances WHERE supplier_id = ?', [id]);
      db.run('DELETE FROM suppliers WHERE id = ?', [id]);
      return { success: true };
    });
  }

  search(query: string): Supplier[] {
    return queryAll<Supplier>(`
      ${BALANCE_SELECT}
      WHERE s.name LIKE ? OR s.phone LIKE ?
      GROUP BY s.id
      ORDER BY s.name
    `, [`%${query}%`, `%${query}%`]);
  }

  // ─── Supply Invoices ──────────────────────────────────────────

  private generateInvoiceNumber(): string {
    const last = queryOne<{ invoice_number: string }>(
      'SELECT invoice_number FROM supply_invoices ORDER BY id DESC LIMIT 1'
    );

    if (!last) return 'SUP-1001';
    const num = parseInt(last.invoice_number.replace('SUP-', ''), 10);
    return `SUP-${num + 1}`;
  }

  private getInvoiceTotal(data: UpdateSupplyInvoiceData): number {
    const validItems = data.items.length > 0 && data.items.every(item =>
      (item.merchandise_id || item.custom_name?.trim()) &&
      Number.isFinite(item.quantity) && item.quantity > 0 &&
      Number.isFinite(item.unit_price) && item.unit_price >= 0
    );
    const total = data.items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
    if (!data.date.trim() || !validItems || !Number.isFinite(total)) {
      throw new Error('بيانات فاتورة التوريد غير صالحة');
    }
    return total;
  }

  private insertInvoiceItems(invoiceId: number, items: UpdateSupplyInvoiceData['items']): void {
    for (const item of items) {
      getDb().run(
        'INSERT INTO supply_invoice_items (supply_invoice_id, merchandise_id, custom_name, quantity, unit_price, unit) VALUES (?, ?, ?, ?, ?, ?)',
        [invoiceId, item.merchandise_id ?? null, item.custom_name ?? null, item.quantity, item.unit_price, item.unit ?? null]
      );
    }
  }

  private requireSupplier(id: number): void {
    if (!queryOne('SELECT id FROM suppliers WHERE id = ?', [id])) throw new Error('المورد غير موجود');
  }

  createInvoice(data: CreateSupplyInvoiceData): { id: number; invoice_number: string; advance_applied: number } {
    const total = this.getInvoiceTotal(data);
    return writeTransaction(() => {
      this.requireSupplier(data.supplier_id);
      const invoiceNumber = this.generateInvoiceNumber();
      getDb().run(
        'INSERT INTO supply_invoices (invoice_number, supplier_id, date, total, notes) VALUES (?, ?, ?, ?, ?)',
        [invoiceNumber, data.supplier_id, data.date, total, data.notes ?? null]
      );
      const invoiceId = this.lastInsertedId();
      this.insertInvoiceItems(invoiceId, data.items);
      const applied = this.applyAdvances(invoiceId, total, this.getAdvances(data.supplier_id));
      return { id: invoiceId, invoice_number: invoiceNumber, advance_applied: applied };
    });
  }

  updateInvoice(supplierId: number, invoiceId: number, data: UpdateSupplyInvoiceData): { success: boolean } {
    const total = this.getInvoiceTotal(data);
    return writeTransaction(() => {
      const db = getDb();
      const previous = queryOne<{ total: number }>(
        'SELECT total FROM supply_invoices WHERE id = ? AND supplier_id = ?', [invoiceId, supplierId]
      );
      if (!previous) {
        throw new Error('فاتورة التوريد غير موجودة');
      }
      db.run(
        'UPDATE supply_invoices SET date = ?, total = ?, notes = ? WHERE id = ?',
        [data.date, total, data.notes ?? null, invoiceId]
      );
      db.run('DELETE FROM supply_invoice_items WHERE supply_invoice_id = ?', [invoiceId]);
      this.insertInvoiceItems(invoiceId, data.items);

      // Retain direct payments and keep advances only up to the revised amount due.
      const directPayments = queryOne<{ total: number }>(
        'SELECT COALESCE(SUM(amount), 0) AS total FROM supplier_payments WHERE supply_invoice_id = ? AND advance_id IS NULL',
        [invoiceId]
      )?.total ?? 0;
      let remaining = Math.max(0, total - directPayments);
      const allocations = queryAll<{ id: number; amount: number }>(`
        SELECT sp.id, sp.amount
        FROM supplier_payments sp
        JOIN supplier_advances sa ON sa.id = sp.advance_id
        WHERE sp.supply_invoice_id = ?
        ORDER BY sa.date, sa.id, sp.id
      `, [invoiceId]);
      for (const allocation of allocations) {
        if (remaining <= AMOUNT_TOLERANCE) {
          db.run('DELETE FROM supplier_payments WHERE id = ?', [allocation.id]);
        } else if (allocation.amount - remaining > AMOUNT_TOLERANCE) {
          db.run('UPDATE supplier_payments SET amount = ? WHERE id = ?', [remaining, allocation.id]);
        }
        remaining -= allocation.amount;
      }
      if (total > previous.total) this.applyAdvances(invoiceId, remaining, this.getAdvances(supplierId));
      return { success: true };
    });
  }

  getInvoicesBySupplier(supplierId: number): SupplyInvoice[] {
    const invoices = queryAll<SupplyInvoice>(`
      SELECT
        si.*,
        COALESCE(SUM(sp.amount), 0) as total_paid
      FROM supply_invoices si
      LEFT JOIN supplier_payments sp ON sp.supply_invoice_id = si.id
      WHERE si.supplier_id = ?
      GROUP BY si.id
      ORDER BY si.date DESC
    `, [supplierId]);

    return invoices.map((inv) => {
      const items = queryAll<SupplyInvoiceItem>(`
        SELECT sii.*, m.name as merchandise_name
        FROM supply_invoice_items sii
        LEFT JOIN merchandise m ON m.id = sii.merchandise_id
        WHERE sii.supply_invoice_id = ?
        ORDER BY sii.id
      `, [inv.id]);

      return { ...inv, items, payments: this.getPaymentsByInvoice(inv.id) };
    });
  }

  deleteInvoice(id: number): { success: boolean } {
    return writeTransaction(() => {
      const db = getDb();
      db.run('DELETE FROM supplier_payments WHERE supply_invoice_id = ?', [id]);
      db.run('DELETE FROM supply_invoice_items WHERE supply_invoice_id = ?', [id]);
      db.run('DELETE FROM supply_invoices WHERE id = ?', [id]);
      return { success: true };
    });
  }

  addAdvance(data: AddSupplierAdvanceData): { id: number; applied_to_existing: number } {
    if (!Number.isFinite(data.amount) || data.amount <= 0 || !data.date.trim()) {
      throw new Error('بيانات الدفعة المقدمة غير صالحة');
    }
    return writeTransaction(() => {
      this.requireSupplier(data.supplier_id);
      getDb().run(
        'INSERT INTO supplier_advances (supplier_id, amount, date, notes) VALUES (?, ?, ?, ?)',
        [data.supplier_id, data.amount, data.date, data.notes ?? null]
      );
      const id = this.lastInsertedId();
      const advance = { ...data, id, used_amount: 0 };
      const openInvoices = queryAll<{ id: number; remaining: number }>(`
        SELECT si.id, si.total - COALESCE(SUM(sp.amount), 0) AS remaining
        FROM supply_invoices si
        LEFT JOIN supplier_payments sp ON sp.supply_invoice_id = si.id
        WHERE si.supplier_id = ?
        GROUP BY si.id
        HAVING remaining > 0
        ORDER BY si.date, si.id
      `, [data.supplier_id]);
      for (const invoice of openInvoices) {
        this.applyAdvances(invoice.id, invoice.remaining, [advance]);
        if (advance.amount - advance.used_amount <= AMOUNT_TOLERANCE) break;
      }
      return { id, applied_to_existing: advance.used_amount };
    });
  }

  deleteAdvance(id: number): { success: boolean } {
    const db = getDb();
    db.run(`
      DELETE FROM supplier_advances
      WHERE id = ? AND NOT EXISTS (SELECT 1 FROM supplier_payments WHERE advance_id = ?)
    `, [id, id]);
    const success = db.getRowsModified() > 0;
    if (success) saveDb();
    return { success };
  }

  private getAdvances(supplierId: number): SupplierAdvance[] {
    return queryAll<SupplierAdvance>(`
      SELECT sa.*, COALESCE(SUM(sp.amount), 0) AS used_amount
      FROM supplier_advances sa
      LEFT JOIN supplier_payments sp ON sp.advance_id = sa.id
      WHERE sa.supplier_id = ?
      GROUP BY sa.id
      ORDER BY sa.date, sa.id
    `, [supplierId]);
  }

  private applyAdvances(invoiceId: number, remaining: number, advances: SupplierAdvance[]): number {
    let applied = 0;
    for (const advance of advances) {
      if (remaining <= AMOUNT_TOLERANCE) break;
      const amount = Math.min(remaining, advance.amount - advance.used_amount);
      if (amount <= AMOUNT_TOLERANCE) continue;
      getDb().run(
        'INSERT INTO supplier_payments (supply_invoice_id, amount, date, notes, advance_id) VALUES (?, ?, ?, ?, ?)',
        [invoiceId, amount, advance.date, 'دفعة مقدمة تلقائية', advance.id]
      );
      advance.used_amount += amount;
      remaining -= amount;
      applied += amount;
    }
    return applied;
  }

  private lastInsertedId(): number {
    const row = queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
    if (!row) throw new Error('تعذر قراءة رقم السجل');
    return row.id;
  }

  // ─── Supplier Payments ────────────────────────────────────────

  addPayment(data: AddSupplierPaymentData): { id: number } {
    const id = runWrite(
      'INSERT INTO supplier_payments (supply_invoice_id, amount, date, notes) VALUES (?, ?, ?, ?)',
      [data.supply_invoice_id, data.amount, data.date, data.notes ?? null]
    );
    return { id };
  }

  getPaymentsByInvoice(invoiceId: number): SupplierPayment[] {
    return queryAll<SupplierPayment>(
      'SELECT * FROM supplier_payments WHERE supply_invoice_id = ? ORDER BY date DESC',
      [invoiceId]
    );
  }

  deletePayment(id: number): { success: boolean } {
    getDb().run('DELETE FROM supplier_payments WHERE id = ?', [id]);
    saveDb();
    return { success: true };
  }
}
