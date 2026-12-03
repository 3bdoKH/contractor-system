import { ipcMain, app, shell, BrowserWindow } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { queryAll, queryOne } from '../db';
import { SupplierRepository } from '../db/repositories/SupplierRepository';
import { ExpenseRepository } from '../db/repositories/ExpenseRepository';
import { IncomeRepository } from '../db/repositories/IncomeRepository';
import { filterLedgerEntries, formatLedgerAmount, getLedgerTotals, ledgerLabels, paymentLabels } from '../../shared/ledger';
import type { LedgerFilters, LedgerKind } from '../../shared/ledger';

function formatNum(n: number): string {
  return Number(n).toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Parse contractor phones: stored as JSON array or legacy plain string */
function parsePhones(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((phone): phone is string => typeof phone === 'string' && !!phone);
  } catch { /* not JSON */ }
  return raw ? [raw] : [];
}

/** Build the contractor contact lines for the PDF header */
function buildContractorContactHtml(cfg: Record<string, string>): string {
  const phones = parsePhones(cfg.contractor_phone);
  const address = cfg.contractor_address?.trim();
  const lines: string[] = [];
  if (phones.length > 0) {
    lines.push(`<div class="print-date">الهاتف: ${escapeHtml(phones.join(' | '))}</div>`);
  }
  if (address) {
    lines.push(`<div class="print-date">العنوان: ${escapeHtml(address)}</div>`);
  }
  return lines.join('\n');
}

function getStatus(total: number, paid: number): string {
  if (paid >= total) return 'مدفوع بالكامل';
  if (paid > 0) return 'مدفوع جزئياً';
  return 'غير مدفوع';
}

// Shared B&W CSS for both customer and supplier reports
const SHARED_CSS = (fontPath: string) => `
  @font-face {
    font-family: 'Cairo';
    src: url('${fontPath}') format('truetype');
    font-weight: 400 700;
    font-style: normal;
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    font-family: 'Cairo', sans-serif;
    font-size: 12px;
    color: #000;
    direction: rtl;
    padding: 30px;
  }

  .header {
    text-align: center;
    margin-bottom: 20px;
    border-bottom: 2px solid #000;
    padding-bottom: 12px;
  }

  .header h1 { font-size: 22px; font-weight: 700; color: #000; }
  .header .print-date { font-size: 11px; color: #444; margin-top: 4px; }
  .header .sub-title { font-size: 13px; color: #000; margin-top: 2px; font-weight: 600; }

  .footer-note {
    margin-top: 20px;
    padding: 10px 14px;
    border: 1px solid #999;
    font-size: 11px;
    color: #000;
    text-align: center;
  }

  .entity-info {
    margin-bottom: 16px;
    padding: 12px;
    border: 1px solid #999;
  }

  .entity-info .name { font-size: 15px; font-weight: 700; margin-bottom: 6px; }
  .entity-info .detail { font-size: 11px; color: #333; margin-top: 3px; }

  .summary-box {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    margin-bottom: 20px;
  }

  .summary-card {
    padding: 10px;
    text-align: center;
    border: 1px solid #999;
  }

  .summary-card .label { font-size: 10px; color: #444; margin-bottom: 4px; }
  .summary-card .value { font-size: 14px; font-weight: 700; color: #000; }

  .invoice-block {
    margin-bottom: 20px;
    border: 1px solid #999;
    overflow: hidden;
    page-break-inside: avoid;
  }

  .invoice-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: #000;
    color: #fff;
    padding: 8px 12px;
    font-size: 11px;
  }

  table { width: 100%; border-collapse: collapse; }

  .items-table th {
    background: #e0e0e0;
    color: #000;
    padding: 7px 10px;
    font-size: 11px;
    font-weight: 700;
    border-bottom: 1px solid #999;
    border: 1px solid #bbb;
  }

  .items-table td {
    padding: 6px 10px;
    font-size: 11px;
    border: 1px solid #ddd;
  }

  .invoice-totals {
    display: flex;
    justify-content: space-around;
    padding: 8px 12px;
    border-top: 2px solid #000;
    font-size: 11px;
    font-weight: 600;
  }

  .payments-section { border-top: 1px solid #999; }

  .payments-header {
    background: #e0e0e0;
    color: #000;
    padding: 6px 12px;
    font-size: 11px;
    font-weight: 700;
    text-align: center;
    border-bottom: 1px solid #999;
  }

  .payments-table th {
    background: #f0f0f0;
    padding: 5px 10px;
    font-size: 10px;
    font-weight: 700;
    border: 1px solid #ccc;
  }

  .payments-table td {
    padding: 5px 10px;
    font-size: 10px;
    border: 1px solid #ddd;
  }

  @media print {
    body { padding: 15px; }
    .invoice-block { page-break-inside: avoid; }
  }
`;

async function printLedgerReport(kind: LedgerKind, filters: LedgerFilters = {}) {
  const repository = kind === 'expenses' ? new ExpenseRepository() : new IncomeRepository();
  const entries = filterLedgerEntries(repository.getAllCombined(), filters);
  const labels = ledgerLabels[kind];
  const title = `تقرير ${labels.title}`;
  const totals = getLedgerTotals(entries);
  const cfg = Object.fromEntries(
    queryAll<{ key: string; value: string }>('SELECT key, value FROM settings').map(row => [row.key, row.value])
  );
  const assetsRoot = app.isPackaged ? process.resourcesPath : app.getAppPath();
  const fontUrl = pathToFileURL(path.join(assetsRoot, 'assets', 'font', 'Cairo.ttf')).href.replace(/'/g, '%27');
  const cards = [
    [`إجمالي ${labels.title}`, totals.total],
    [labels.manual, totals.manual],
    [labels.payments, totals.payments],
  ] as const;
  const rows = entries.map(entry => `
    <tr>
      <td class="date"><bdi dir="ltr">${escapeHtml(entry.date)}</bdi></td>
      <td>${escapeHtml(entry.description)}</td>
      <td>${entry.type === 'manual' ? 'يدوي' : paymentLabels[entry.type]}</td>
      <td class="amount">${formatLedgerAmount(entry.amount)} ج.م</td>
      <td>${escapeHtml(entry.notes || '-')}</td>
    </tr>
  `).join('');

  const html = `<!doctype html>
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src file:">
        <title>${title}</title>
        <style>
          ${SHARED_CSS(fontUrl)}
          .filters { margin-bottom: 12px; font-size: 11px; overflow-wrap: anywhere; }
          .filters p { margin-bottom: 3px; }
          .items-table { table-layout: fixed; }
          .items-table td { overflow-wrap: anywhere; white-space: pre-wrap; vertical-align: top; }
          .items-table tr { break-inside: avoid; }
          .items-table tbody tr:nth-child(even) { background: #f4f4f4; }
          .items-table .amount, .items-table .date { text-align: center; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>${escapeHtml(cfg.contractor_name || 'نظام المقاول')}</h1>
          <div class="sub-title">${title}</div>
          ${buildContractorContactHtml(cfg)}
          <div class="print-date">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')}</div>
        </div>
        <div class="filters">
          ${filters.startDate ? `<p>من تاريخ: <bdi dir="ltr">${escapeHtml(filters.startDate)}</bdi></p>` : ''}
          ${filters.endDate ? `<p>إلى تاريخ: <bdi dir="ltr">${escapeHtml(filters.endDate)}</bdi></p>` : ''}
          ${!filters.startDate && !filters.endDate ? '<p>الفترة: كل التواريخ</p>' : ''}
          ${filters.query ? `<p>البحث: ${escapeHtml(filters.query)}</p>` : ''}
          <p>عدد البنود: ${entries.length.toLocaleString('ar-EG')}</p>
        </div>
        <div class="summary-box">
          ${cards.map(([label, total]) => `
            <div class="summary-card">
              <div class="label">${label}</div>
              <div class="value">${formatLedgerAmount(total)} ج.م</div>
            </div>
          `).join('')}
        </div>
        <table class="items-table">
          <colgroup><col style="width: 16%"><col style="width: 26%"><col style="width: 18%"><col style="width: 16%"><col style="width: 24%"></colgroup>
          <thead><tr><th>التاريخ</th><th>البيان</th><th>النوع</th><th>المبلغ</th><th>ملاحظات</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="5">لا توجد بنود مطابقة</td></tr>'}</tbody>
        </table>
        ${cfg.pdf_footer_note ? `<div class="footer-note">${escapeHtml(cfg.pdf_footer_note)}</div>` : ''}
      </body>
    </html>`;

  const fileId = randomUUID();
  const tempPath = path.join(app.getPath('temp'), `${kind}-${fileId}.html`);
  const outputPath = path.join(app.getPath('documents'), `${kind}-${Date.now()}-${fileId.slice(0, 8)}.pdf`);
  const win = new BrowserWindow({ show: false });
  try {
    await fs.promises.writeFile(tempPath, html, 'utf8');
    await win.loadFile(tempPath);
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
    await fs.promises.writeFile(outputPath, pdf);
  } finally {
    win.destroy();
    await fs.promises.rm(tempPath, { force: true });
  }

  const openError = await shell.openPath(outputPath).catch(() => 'Could not open PDF');
  return { path: outputPath, opened: !openError };
}

export function registerPrintHandlers() {
  ipcMain.handle('print:expensesReport', (_event, filters?: LedgerFilters) => printLedgerReport('expenses', filters));
  ipcMain.handle('print:incomesReport', (_event, filters?: LedgerFilters) => printLedgerReport('incomes', filters));
  ipcMain.handle('print:customerReport', async (_event, customerId: number, options?: { skipPaid?: boolean; invoiceIds?: number[] }) => {
    const skipPaid = options?.skipPaid ?? false;
    const invoiceIds = options?.invoiceIds;

    const settingRows = queryAll<{ key: string; value: string }>('SELECT key, value FROM settings');
    const cfg: Record<string, string> = {};
    settingRows.forEach((s) => { cfg[s.key] = s.value; });

    const customer = queryOne('SELECT * FROM customers WHERE id = ?', [customerId]) as any;
    if (!customer) throw new Error('Customer not found');

    const allInvoices = queryAll(`
      SELECT i.*, COALESCE(SUM(p.amount), 0) as total_paid
      FROM invoices i
      LEFT JOIN payments p ON p.invoice_id = i.id
      WHERE i.customer_id = ?
      GROUP BY i.id
      ORDER BY i.date DESC
    `, [customerId]) as any[];

    let invoices = allInvoices;
    if (invoiceIds && Array.isArray(invoiceIds)) {
      invoices = invoices.filter((inv: any) => invoiceIds.includes(inv.id));
    }
    if (skipPaid) {
      invoices = invoices.filter((inv: any) => inv.total_paid < inv.total);
    }

    const invoicesWithDetails = invoices.map((inv) => {
      const items = queryAll(`
        SELECT ii.*, COALESCE(m.name, ii.custom_name) as item_name
        FROM invoice_items ii
        LEFT JOIN merchandise m ON m.id = ii.merchandise_id
        WHERE ii.invoice_id = ?
      `, [inv.id]) as any[];
      const payments = queryAll(`
        SELECT * FROM payments WHERE invoice_id = ? ORDER BY date ASC
      `, [inv.id]) as any[];
      return { ...inv, items, payments };
    });

    const totalInvoiced = invoicesWithDetails.reduce((s, i) => s + i.total, 0);
    const totalPaid = invoicesWithDetails.reduce((s, i) => s + i.total_paid, 0);
    const remaining = totalInvoiced - totalPaid;

    // Advance balance
    const advRow = queryOne<{ balance: number }>(
      'SELECT COALESCE(SUM(amount - used_amount), 0) as balance FROM customer_advances WHERE customer_id = ?',
      [customerId]
    );
    const advanceBalance = advRow?.balance ?? 0;
    const advances = queryAll(
      'SELECT * FROM customer_advances WHERE customer_id = ? ORDER BY date ASC',
      [customerId]
    ) as any[];

    const invoicesHTML = invoicesWithDetails.map(inv => {
      const invPaid = inv.total_paid;
      const invRemaining = inv.total - invPaid;
      const status = getStatus(inv.total, invPaid);

      const itemsRows = inv.items.map((item: any, i: number) => `
        <tr style="background:${i % 2 === 0 ? '#fff' : '#f4f4f4'}">
          <td style="text-align: center;">${item.item_name || ''}</td>
          <td style="text-align: center;">${item.quantity}</td>
          <td style="text-align: center;">${item.unit || '-'}</td>
          <td style="text-align: center;">${formatNum(item.unit_price)}</td>
          <td style="text-align: center;">${formatNum(item.quantity * item.unit_price)}</td>
        </tr>
      `).join('');

      const paymentsRows = inv.payments.length > 0 ? `
        <div class="payments-section">
          <div class="payments-header">سجل الدفعات</div>
          <table class="payments-table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>المبلغ</th>
                <th>النوع</th>
                <th>ملاحظات</th>
              </tr>
            </thead>
            <tbody>
              ${inv.payments.map((p: any) => `
                <tr style="background: ${p.is_advance ? '#f0fdfc' : '#fff'}">
                  <td style="text-align: center;">${p.date}</td>
                  <td style="text-align: center;">${formatNum(p.amount)} ج.م</td>
                  <td style="text-align: center; font-weight: ${p.is_advance ? '700' : 'normal'}; color: ${p.is_advance ? '#0f766e' : '#000'}">${p.is_advance ? 'دفعة مقدمة' : 'دفعة عادية'}</td>
                  <td style="text-align: center;">${(!p.is_advance && p.notes) ? p.notes : '-'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '';

      return `
        <div class="invoice-block">
          <div class="invoice-header">
            <span>فاتورة رقم: ${inv.invoice_number}</span>
            <span>التاريخ: ${inv.date}</span>
            <span style="font-weight:bold">${status}</span>
          </div>
          <table class="items-table">
            <thead>
              <tr>
                <th>الصنف</th>
                <th>الكمية</th>
                <th>الوحدة</th>
                <th>سعر الوحدة</th>
                <th>الإجمالي</th>
              </tr>
            </thead>
            <tbody>${itemsRows}</tbody>
          </table>
          <div class="invoice-totals">
            <span>الإجمالي: <strong>${formatNum(inv.total)} ج.م</strong></span>
            <span>المدفوع: <strong>${formatNum(invPaid)} ج.م</strong></span>
            <span>المتبقي: <strong>${formatNum(invRemaining)} ج.م</strong></span>
          </div>
          ${paymentsRows}
        </div>
      `;
    }).join('');

    const fontPath = path.join(process.resourcesPath, 'assets', 'font', 'Cairo.ttf').replace(/\\/g, '/');
    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <style>${SHARED_CSS(fontPath)}</style>
      </head>
      <body>
        <div class="header">
          <h1>${cfg.contractor_name || 'نظام المقاول'}</h1>
          <div class="sub-title">${cfg.pdf_header_title || 'كشف حساب'}${invoiceIds && Array.isArray(invoiceIds) ? ' — فواتير محددة فقط' : ''}${skipPaid ? ' — الفواتير غير المسددة فقط' : ''}</div>
          ${buildContractorContactHtml(cfg)}
          <div class="print-date">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')}</div>
        </div>

        <div class="entity-info">
          <div class="name">${customer.name}</div>
          ${customer.phone ? `<div class="detail">الهاتف: ${customer.phone}</div>` : ''}
          ${customer.address ? `<div class="detail">العنوان: ${customer.address}</div>` : ''}
        </div>

        <div class="summary-box" style="grid-template-columns: repeat(4, 1fr);">
          <div class="summary-card">
            <div class="label">إجمالي الفواتير</div>
            <div class="value">${formatNum(totalInvoiced)} ج.م</div>
          </div>
          <div class="summary-card">
            <div class="label">إجمالي المدفوع</div>
            <div class="value">${formatNum(totalPaid)} ج.م</div>
          </div>
          <div class="summary-card">
            <div class="label">الرصيد المتبقي</div>
            <div class="value">${formatNum(remaining)} ج.م</div>
          </div>
          <div class="summary-card" style="border: 1px solid #0f766e;">
            <div class="label" style="color: #0f766e;">رصيد مقدم متاح</div>
            <div class="value" style="color: ${advanceBalance > 0 ? '#0f766e' : '#999'};">${formatNum(advanceBalance)} ج.م</div>
          </div>
        </div>

        ${invoicesHTML}

        ${advances.length > 0 ? `
          <div class="invoice-block" style="margin-top: 20px;">
            <div class="invoice-header" style="background: #0f766e;">
              <span>سجل الدفعات المقدمة</span>
              <span>الرصيد المتاح: ${formatNum(advanceBalance)} ج.م</span>
            </div>
            <table class="payments-table">
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>المبلغ الأصلي</th>
                  <th>المستخدم</th>
                  <th>المتبقي</th>
                  <th>ملاحظات</th>
                </tr>
              </thead>
              <tbody>
                ${advances.map((adv: any, i: number) => `
                  <tr style="background: ${i % 2 === 0 ? '#f0fdfc' : '#fff'};">
                    <td style="text-align: center;">${adv.date}</td>
                    <td style="text-align: center;">${formatNum(adv.amount)} ج.م</td>
                    <td style="text-align: center;">${formatNum(adv.used_amount)} ج.م</td>
                    <td style="text-align: center; font-weight: 700; color: ${(adv.amount - adv.used_amount) > 0 ? '#0f766e' : '#999'};">${formatNum(adv.amount - adv.used_amount)} ج.م</td>
                    <td style="text-align: center;">${adv.notes || '-'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}

        ${cfg.pdf_footer_note ? `<div class="footer-note">${cfg.pdf_footer_note}</div>` : ''}
      </body>
      </html>
    `;

    const tmpHtml = path.join(app.getPath('temp'), `report-${customerId}.html`);
    fs.writeFileSync(tmpHtml, html, 'utf-8');
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: false } });
    await win.loadFile(tmpHtml);
    const docsDir = app.getPath('documents');
    const outputPath = path.join(docsDir, `customer-${customerId}-${Date.now()}.pdf`);
    const pdfBuffer = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } });
    win.close();
    fs.writeFileSync(outputPath, pdfBuffer);
    fs.unlinkSync(tmpHtml);
    shell.openPath(outputPath);
    return outputPath;
  });

  ipcMain.handle('print:supplierReport', async (_event, supplierId: number) => {
    const settingRows = queryAll<{ key: string; value: string }>('SELECT key, value FROM settings');
    const cfg: Record<string, string> = {};
    settingRows.forEach((s) => { cfg[s.key] = s.value; });

    const supplier = new SupplierRepository().getById(supplierId);
    if (!supplier) throw new Error('Supplier not found');

    const { total_invoiced: totalInvoiced, total_paid: totalPaid, advance_balance: advanceBalance } = supplier;
    const remaining = totalInvoiced - totalPaid;

    const invoicesHTML = supplier.invoices.map(inv => {
      const invPaid = inv.total_paid;
      const invRemaining = inv.total - invPaid;
      const status = getStatus(inv.total, invPaid);
      const payments = [...(inv.payments ?? [])].sort((a, b) => a.date.localeCompare(b.date));

      const itemsRows = (inv.items ?? []).map((item, i) => `
        <tr style="background:${i % 2 === 0 ? '#fff' : '#f4f4f4'}">
          <td style="text-align: center;">${item.merchandise_name ?? item.custom_name ?? ''}</td>
          <td style="text-align: center;">${item.quantity}</td>
          <td style="text-align: center;">${item.unit || '-'}</td>
          <td style="text-align: center;">${formatNum(item.unit_price)}</td>
          <td style="text-align: center;">${formatNum(item.quantity * item.unit_price)}</td>
        </tr>
      `).join('');

      const paymentsRows = payments.length > 0 ? `
        <div class="payments-section">
          <div class="payments-header">سجل الدفعات</div>
          <table class="payments-table">
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>المبلغ</th>
                <th>ملاحظات</th>
              </tr>
            </thead>
            <tbody>
              ${payments.map(p => `
                <tr>
                  <td style="text-align: center;">${p.date}</td>
                  <td style="text-align: center;">${formatNum(p.amount)} ج.م</td>
                  <td style="text-align: center;">${p.notes || '-'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : '';

      return `
        <div class="invoice-block">
          <div class="invoice-header">
            <span>فاتورة توريد رقم: ${inv.invoice_number}</span>
            <span>التاريخ: ${inv.date}</span>
            <span style="font-weight:bold">${status}</span>
          </div>
          <table class="items-table">
            <thead>
              <tr>
                <th>الصنف</th>
                <th>الكمية</th>
                <th>الوحدة</th>
                <th>سعر الوحدة</th>
                <th>الإجمالي</th>
              </tr>
            </thead>
            <tbody>${itemsRows}</tbody>
          </table>
          <div class="invoice-totals">
            <span>الإجمالي: <strong>${formatNum(inv.total)} ج.م</strong></span>
            <span>المدفوع: <strong>${formatNum(invPaid)} ج.م</strong></span>
            <span>المتبقي: <strong>${formatNum(invRemaining)} ج.م</strong></span>
          </div>
          ${paymentsRows}
        </div>
      `;
    }).join('');

    const fontPath = path.join(process.resourcesPath, 'assets', 'font', 'Cairo.ttf').replace(/\\/g, '/');
    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <style>${SHARED_CSS(fontPath)}</style>
      </head>
      <body>
        <div class="header">
          <h1>${cfg.contractor_name || 'نظام المقاول'}</h1>
          <div class="sub-title">${cfg.pdf_header_title || 'كشف حساب'}</div>
          ${buildContractorContactHtml(cfg)}
          <div class="print-date">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-EG')}</div>
        </div>

        <div class="entity-info">
          <div class="name">${supplier.name}</div>
          ${supplier.phone ? `<div class="detail">الهاتف: ${supplier.phone}</div>` : ''}
          ${supplier.address ? `<div class="detail">العنوان: ${supplier.address}</div>` : ''}
        </div>

        <div class="summary-box" style="grid-template-columns: repeat(4, 1fr);">
          <div class="summary-card">
            <div class="label">إجمالي التوريدات</div>
            <div class="value">${formatNum(totalInvoiced)} ج.م</div>
          </div>
          <div class="summary-card">
            <div class="label">إجمالي المدفوع</div>
            <div class="value">${formatNum(totalPaid)} ج.م</div>
          </div>
          <div class="summary-card">
            <div class="label">المستحق للمورد</div>
            <div class="value">${formatNum(remaining)} ج.م</div>
          </div>
          <div class="summary-card">
            <div class="label">الرصيد المقدم المتاح</div>
            <div class="value">${formatNum(advanceBalance)} ج.م</div>
          </div>
        </div>

        ${invoicesHTML}
        ${cfg.pdf_footer_note ? `<div class="footer-note">${cfg.pdf_footer_note}</div>` : ''}
      </body>
      </html>
    `;

    const tmpHtml = path.join(app.getPath('temp'), `supplier-report-${supplierId}.html`);
    fs.writeFileSync(tmpHtml, html, 'utf-8');
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: false } });
    await win.loadFile(tmpHtml);
    const docsDir = app.getPath('documents');
    const outputPath = path.join(docsDir, `supplier-${supplierId}-${Date.now()}.pdf`);
    const pdfBuffer = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } });
    win.close();
    fs.writeFileSync(outputPath, pdfBuffer);
    fs.unlinkSync(tmpHtml);
    shell.openPath(outputPath);
    return outputPath;
  });
}
