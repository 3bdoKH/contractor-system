import React, { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';

interface SupplierAdvanceModalProps {
  supplierId: number;
  onClose: () => void;
  onSaved: (applied: number) => void;
}

export default function SupplierAdvanceModal({ supplierId, onClose, onSaved }: SupplierAdvanceModalProps) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => new Date().toLocaleDateString('sv-SE'));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || !date) {
      setError('يرجى إدخال مبلغ صحيح وتاريخ الدفعة');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const result = await window.api.suppliers.addAdvance({
        supplier_id: supplierId,
        amount: value,
        date,
        notes: notes.trim() || undefined,
      });
      onSaved(result.applied_to_existing);
    } catch {
      setError('حدث خطأ أثناء حفظ الدفعة المقدمة');
    } finally {
      setSaving(false);
    }
  }

  const inputClass = 'w-full px-4 py-2.5 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="supplier-advance-title" className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4" dir="rtl">
        <div className="flex items-center justify-between p-6 border-b border-slate-100">
          <h2 id="supplier-advance-title" className="text-lg font-bold text-slate-900">إضافة دفعة مقدمة للمورد</h2>
          <button type="button" aria-label="إغلاق" disabled={saving} onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-sm text-teal-800 bg-teal-50 rounded-xl p-3">
            تُخصم الدفعة من أقدم الفواتير المستحقة أولاً، ويُحفظ المتبقي للفواتير القادمة.
          </p>
          {error && <div role="alert" className="flex items-center gap-2 p-3 bg-red-50 text-red-700 rounded-lg text-sm"><AlertCircle size={16} />{error}</div>}
          <label className="block text-sm font-medium text-slate-700">
            <span className="block mb-1.5">المبلغ (ج.م)</span>
            <input type="number" min="0.01" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} className={inputClass} required autoFocus />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            <span className="block mb-1.5">التاريخ</span>
            <input type="date" value={date} onChange={event => setDate(event.target.value)} className={inputClass} required />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            <span className="block mb-1.5">ملاحظات</span>
            <input value={notes} onChange={event => setNotes(event.target.value)} className={inputClass} placeholder="اختياري" />
          </label>
          <div className="flex gap-3 pt-2">
            <button type="submit" disabled={saving} className="flex-1 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-medium py-2.5 rounded-xl">{saving ? 'جاري الحفظ...' : 'تسجيل الدفعة'}</button>
            <button type="button" disabled={saving} onClick={onClose} className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium py-2.5 rounded-xl">إلغاء</button>
          </div>
        </form>
      </div>
    </div>
  );
}
