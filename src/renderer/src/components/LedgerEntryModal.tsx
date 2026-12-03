import React, { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import type { LedgerEntry, ManualLedgerEntryInput } from '../../../shared/ledger';

interface LedgerEntryModalProps {
  entryLabel: string;
  entry?: LedgerEntry;
  onSave: (data: ManualLedgerEntryInput) => Promise<string | undefined>;
  onClose: () => void;
}

const inputClass = 'w-full px-4 py-3 border border-slate-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 text-sm';

export default function LedgerEntryModal({ entryLabel, entry, onSave, onClose }: LedgerEntryModalProps) {
  const [description, setDescription] = useState(entry?.description ?? '');
  const [amount, setAmount] = useState(entry ? String(entry.amount) : '');
  const [date, setDate] = useState(() => entry?.date ?? new Date().toLocaleDateString('sv-SE'));
  const [notes, setNotes] = useState(entry?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const amountValue = Number(amount);
    if (!description.trim()) {
      setError('البيان مطلوب');
      return;
    }
    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      setError('يرجى إدخال مبلغ صحيح');
      return;
    }
    if (!date) {
      setError('التاريخ مطلوب');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const saveError = await onSave({ description: description.trim(), amount: amountValue, date, notes: notes.trim() || undefined });
      if (saveError) setError(saveError);
    } catch (error) {
      console.error('Failed to save ledger entry', error);
      setError('تعذر حفظ البند');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="ledger-entry-title" className="w-full max-w-md mx-4 bg-white rounded-2xl shadow-2xl max-h-[90vh] overflow-auto" dir="rtl">
        <div className="flex items-center justify-between p-6 border-b border-slate-100">
          <h2 id="ledger-entry-title" className="text-lg font-bold text-slate-900">
            {entry ? `تعديل ${entryLabel} يدوي` : `إضافة ${entryLabel} يدوي جديد`}
          </h2>
          <button type="button" disabled={saving} onClick={onClose} aria-label="إغلاق" className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 transition-colors">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && <div role="alert" className="flex items-center gap-2 p-3 bg-red-50 text-red-700 rounded-lg text-sm"><AlertCircle size={16} />{error}</div>}
          <label className="block text-sm font-medium text-slate-700">
            <span className="block mb-1.5">البيان <span className="text-red-500">*</span></span>
            <input value={description} onChange={event => setDescription(event.target.value)} className={inputClass} required autoFocus />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            <span className="block mb-1.5">المبلغ <span className="text-red-500">*</span></span>
            <input type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} className={inputClass} required placeholder="0.00" />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            <span className="block mb-1.5">التاريخ <span className="text-red-500">*</span></span>
            <input type="date" value={date} onChange={event => setDate(event.target.value)} className={inputClass} required />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            <span className="block mb-1.5">ملاحظات</span>
            <textarea value={notes} onChange={event => setNotes(event.target.value)} className={`${inputClass} resize-none`} rows={3} placeholder="ملاحظات اختيارية" />
          </label>
          <div className="flex gap-3 pt-4">
            <button type="submit" disabled={saving} className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold py-3 rounded-xl">
              {saving ? 'جاري الحفظ...' : entry ? 'حفظ التعديلات' : 'إضافة'}
            </button>
            <button type="button" onClick={onClose} disabled={saving} className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3 rounded-xl">إلغاء</button>
          </div>
        </form>
      </div>
    </div>
  );
}
