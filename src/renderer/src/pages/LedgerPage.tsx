import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Search, Receipt, Calendar, CreditCard, Coins, Edit2, Printer } from 'lucide-react';
import { filterLedgerEntries, formatLedgerAmount, getLedgerTotals, ledgerLabels, paymentLabels } from '../../../shared/ledger';
import type { LedgerEntry, LedgerFilters, LedgerKind, ManualLedgerEntryInput } from '../../../shared/ledger';
import LedgerEntryModal from '../components/LedgerEntryModal';

const restartForLedgerUpdate = 'أعد تشغيل التطبيق لتحميل تحديث تعديل البنود، ثم حاول مرة أخرى.';

export default function LedgerPage({ kind }: { kind: LedgerKind }) {
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState<{ entry?: LedgerEntry } | null>(null);
  const [filters, setFilters] = useState({ query: '', startDate: '', endDate: '' });
  const [printing, setPrinting] = useState(false);
  const [pageError, setPageError] = useState('');
  const [printMessage, setPrintMessage] = useState('');

  const labels = ledgerLabels[kind];
  const entryLabel = kind === 'expenses' ? 'مصروف' : 'إيراد';
  const api = window.api[kind];

  useEffect(() => { void loadEntries(); }, [kind]);

  async function loadEntries() {
    setLoading(true);
    setPageError('');
    try {
      setEntries(await api.getAll());
    } catch {
      setPageError('تعذر تحميل البنود');
    } finally {
      setLoading(false);
    }
  }

  async function handleSave(data: ManualLedgerEntryInput): Promise<string | undefined> {
    if (editor?.entry) {
      if (typeof api.update !== 'function') return restartForLedgerUpdate;
      try {
        const result = await api.update(editor.entry.id, data);
        if (!result.success) return 'لم يعد هذا البند موجوداً. أغلق النافذة وحدّث القائمة.';
      } catch (error) {
        // Forge can reload the renderer and preload before its main process is restarted.
        if (String(error).includes(`No handler registered for '${kind}:update'`)) {
          return restartForLedgerUpdate;
        }
        throw error;
      }
    } else {
      await api.create(data);
    }
    await loadEntries();
    setEditor(null);
  }

  async function handleDelete(entry: LedgerEntry) {
    if (entry.type === 'supplier_advance') return;
    const label = entry.type === 'manual' ? entryLabel : paymentLabels[entry.type];
    const balanceNotice = entry.type === 'manual' ? '' : ' سيتم تعديل رصيد الحساب تلقائياً.';
    const message = `هل تريد حذف ${label} "${entry.description}" بقيمة ${formatLedgerAmount(entry.amount)} ج.م؟${balanceNotice}`;
    if (!confirm(message)) return;

    try {
      if (entry.type === 'manual') await api.delete(entry.id);
      else if (entry.type === 'supplier_payment') await window.api.supplierPayments.delete(entry.id);
      else await window.api.payments.delete(entry.id);
      await loadEntries();
    } catch {
      setPageError('فشل حذف البند');
    }
  }

  function updateFilters(patch: LedgerFilters) {
    setFilters(previous => ({ ...previous, ...patch }));
    setPrintMessage('');
  }

  async function handlePrint() {
    setPrinting(true);
    setPrintMessage('');
    setPageError('');
    try {
      const print = kind === 'expenses' ? window.api.print.expensesReport : window.api.print.incomesReport;
      const result = await print(filters);
      if (!result.opened) setPrintMessage(`تم حفظ التقرير في ${result.path} وتعذر فتحه تلقائياً.`);
    } catch {
      setPageError('فشل إنشاء التقرير');
    } finally {
      setPrinting(false);
    }
  }

  const filteredEntries = filterLedgerEntries(entries, filters);
  const totals = getLedgerTotals(filteredEntries);
  const groups = new Map<string, LedgerEntry[]>();
  for (const entry of filteredEntries) {
    const day = groups.get(entry.date);
    if (day) day.push(entry);
    else groups.set(entry.date, [entry]);
  }
  const days = [...groups].sort(([a], [b]) => b.localeCompare(a));
  const hasFilters = filters.query || filters.startDate || filters.endDate;

  return (
    <div className="p-6 space-y-6" dir="rtl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setEditor({})} className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-medium px-4 py-2.5 rounded-xl transition-colors shadow-sm text-sm">
            <Plus size={18} />
            إضافة {entryLabel} جديد
          </button>
          <button onClick={handlePrint} disabled={printing || loading || !filteredEntries.length} className="flex items-center gap-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white font-medium px-4 py-2.5 rounded-xl transition-colors text-sm">
            <Printer size={17} />
            {printing ? 'جاري إعداد التقرير...' : 'طباعة التقرير'}
          </button>
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{labels.title}</h1>
          <p className="text-slate-500 text-sm mt-0.5">
            {kind === 'expenses' ? 'تسجيل ومتابعة المصروفات اليومية ودفعات الموردين' : 'تسجيل ومتابعة الإيرادات اليومية ودفعات العملاء'}
          </p>
        </div>
      </div>

      {pageError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{pageError}</p>}
      {printMessage && <p role="status" className="break-words rounded-xl bg-blue-50 p-3 text-sm text-blue-800">{printMessage}</p>}

      {/* Summary Cards */}
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex items-center justify-between">
          <div className="bg-blue-50 p-3 rounded-xl text-blue-600">
            <Coins size={24} />
          </div>
          <div className="text-right">
            <p className="text-xs font-bold text-slate-400 mb-1">إجمالي {labels.title}</p>
            <p className="text-xl font-black text-slate-900">{formatLedgerAmount(totals.total)} ج.م</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex items-center justify-between">
          <div className="bg-emerald-50 p-3 rounded-xl text-emerald-600">
            <Receipt size={24} />
          </div>
          <div className="text-right">
            <p className="text-xs font-bold text-slate-400 mb-1">{labels.manual}</p>
            <p className="text-xl font-black text-emerald-700">{formatLedgerAmount(totals.manual)} ج.م</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex items-center justify-between">
          <div className="bg-indigo-50 p-3 rounded-xl text-indigo-600">
            <CreditCard size={24} />
          </div>
          <div className="text-right">
            <p className="text-xs font-bold text-slate-400 mb-1">{labels.payments}</p>
            <p className="text-xl font-black text-indigo-700">{formatLedgerAmount(totals.payments)} ج.م</p>
          </div>
        </div>
      </div>

      {/* Filters Form */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 grid grid-cols-4 gap-4 items-end">
        <div className="col-span-2 relative">
          <label htmlFor="ledger-search" className="block text-xs font-semibold text-slate-500 mb-1.5">بحث</label>
          <div className="relative">
            <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              id="ledger-search"
              value={filters.query}
              onChange={e => updateFilters({ query: e.target.value })}
              placeholder="بحث في البيان أو الملاحظات..."
              className="w-full pr-9 pl-4 py-2.5 border border-slate-200 rounded-xl bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ledger-start-date" className="block text-xs font-semibold text-slate-500 mb-1.5">من تاريخ</label>
          <input
            type="date"
            id="ledger-start-date"
            value={filters.startDate}
            onChange={e => updateFilters({ startDate: e.target.value })}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition text-sm text-slate-700"
          />
        </div>

        <div>
          <label htmlFor="ledger-end-date" className="block text-xs font-semibold text-slate-500 mb-1.5">إلى تاريخ</label>
          <input
            type="date"
            id="ledger-end-date"
            value={filters.endDate}
            onChange={e => updateFilters({ endDate: e.target.value })}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition text-sm text-slate-700"
          />
        </div>
      </div>

      {/* Entries grouped by date */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map(i => (
            <div key={i} className="space-y-2">
              <div className="w-32 h-6 bg-slate-100 rounded animate-pulse"></div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                {[1, 2].map(j => (
                  <div key={j} className="flex justify-between items-center py-2 animate-pulse">
                    <div className="w-24 h-4 bg-slate-100 rounded"></div>
                    <div className="w-48 h-4 bg-slate-100 rounded"></div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : days.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center bg-white rounded-2xl border border-slate-200">
          <div className="bg-slate-50 p-4 rounded-full mb-4">
            <Receipt size={40} className="text-slate-300" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 mb-1">لا توجد بنود</h3>
          <p className="text-slate-500 max-w-sm text-sm">
            {hasFilters ? 'لا توجد نتائج تطابق فلاتر البحث الحالية' : `ابدأ بإضافة ${entryLabel} يدوي.`}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {days.map(([date, items]) => {
            const dayTotal = items.reduce((sum, item) => sum + item.amount, 0);
            return (
              <div key={date} className="space-y-2">
                {/* Date Header */}
                <div className="flex justify-between items-center px-2">
                  <div className="flex items-center gap-2 text-slate-700">
                    <Calendar size={16} className="text-slate-400" />
                    <span className="font-bold text-sm">{date}</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
                    اليومي: {formatLedgerAmount(dayTotal)} ج.م
                  </div>
                </div>

                {/* Date Items Card */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="divide-y divide-slate-100">
                    {items.map(item => (
                      <div key={`${item.type}-${item.id}`} className="flex items-center justify-between px-5 py-4 hover:bg-slate-50/50 transition-colors">
                        {/* Right Section: Amount & Action */}
                        <div className="flex items-center gap-4">
                          {item.type === 'manual' && (
                            <button type="button" onClick={() => setEditor({ entry: item })} className="p-2 text-blue-600 hover:bg-blue-50 rounded-xl transition" title="تعديل" aria-label={`تعديل ${item.description}`}>
                              <Edit2 size={16} />
                            </button>
                          )}
                          {item.type !== 'supplier_advance' && (
                            <button
                              onClick={() => handleDelete(item)}
                              className="p-2 text-red-500 hover:bg-red-50 rounded-xl transition"
                              title="حذف"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                          <div className="text-left">
                            <span className="font-bold text-slate-900">{formatLedgerAmount(item.amount)} ج.م</span>
                          </div>
                        </div>

                        {/* Left Section: Description & Type Badge */}
                        <div className="text-right flex items-center gap-3">
                          <div className="flex flex-col items-end">
                            <p className="font-semibold text-slate-800 text-sm">{item.description}</p>
                            {item.notes && <p className="text-xs text-slate-400 mt-1">{item.notes}</p>}
                          </div>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${item.type === 'manual'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                            : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                            }`}>
                            {item.type === 'manual' ? entryLabel : paymentLabels[item.type]}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editor && (
        <LedgerEntryModal entryLabel={entryLabel} entry={editor.entry} onSave={handleSave} onClose={() => setEditor(null)} />
      )}
    </div>
  );
}
