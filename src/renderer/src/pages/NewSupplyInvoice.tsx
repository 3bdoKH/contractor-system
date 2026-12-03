import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowRight, Plus, Trash2, AlertCircle } from 'lucide-react';
import { formatCurrency } from '../utils';

interface ItemRow {
  id: string;
  merchandise_id: number | null;
  custom_name: string;
  useCustom: boolean;
  quantity: string;
  unit_price: string;
  unit: string;
}

function newRow(): ItemRow {
  return {
    id: Math.random().toString(36).slice(2),
    merchandise_id: null,
    custom_name: '',
    useCustom: false,
    quantity: '',
    unit_price: '',
    unit: '',
  };
}

export default function NewSupplyInvoice() {
  const { id, invoiceId } = useParams<{ id: string; invoiceId: string }>();
  const navigate = useNavigate();
  const supplierId = Number(id);
  const isEditing = invoiceId !== undefined;
  const supplierPath = `/suppliers/${supplierId}`;

  const [supplier, setSupplier] = useState<{ name: string } | null>(null);
  const [merchandise, setMerchandise] = useState<MerchandiseWithUnits[]>([]);
  const [date, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<ItemRow[]>([newRow()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      window.api.suppliers.getById(supplierId),
      window.api.merchandise.getAllWithUnits(),
    ]).then(([sup, merch]) => {
      if (!active) return;
      if (!sup) { navigate('/suppliers'); return; }
      if (isEditing) {
        const invoice = sup.invoices.find(item => item.id === Number(invoiceId));
        if (!invoice) { navigate(supplierPath, { replace: true }); return; }
        setDate(invoice.date);
        setNotes(invoice.notes ?? '');
        setRows(invoice.items?.length ? invoice.items.map(item => ({
          id: String(item.id),
          merchandise_id: item.merchandise_id ?? null,
          custom_name: item.custom_name ?? '',
          useCustom: !item.merchandise_id,
          quantity: String(item.quantity),
          unit_price: String(item.unit_price),
          unit: item.unit ?? '',
        })) : [newRow()]);
      }
      setSupplier({ name: sup.name });
      setMerchandise(merch);
    }).catch(() => {
      if (active) setError('تعذر تحميل بيانات الفاتورة');
    });
    return () => { active = false; };
  }, [supplierId, invoiceId, isEditing, navigate, supplierPath]);

  function updateRow(id: string, patch: Partial<ItemRow>) {
    setRows(rs => rs.map(r => {
      if (r.id !== id) return r;
      const updated = { ...r, ...patch };
      if ('merchandise_id' in patch && patch.merchandise_id) {
        const item = merchandise.find(m => m.id === patch.merchandise_id);
        const defUnit = item?.units.find(u => u.is_default === 1) ?? item?.units[0];
        if (defUnit) updated.unit = defUnit.unit;
      }
      return updated;
    }));
  }

  function removeRow(id: string) {
    setRows(rs => rs.length > 1 ? rs.filter(r => r.id !== id) : rs);
  }

  const grandTotal = rows.reduce((sum, r) => {
    return sum + (parseFloat(r.quantity) || 0) * (parseFloat(r.unit_price) || 0);
  }, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!supplier || saving) return;
    setError('');

    if (!date.trim()) { setError('يرجى إدخال تاريخ الفاتورة'); return; }

    const validRows = rows.filter(r => {
      const hasName = r.useCustom ? r.custom_name.trim() : r.merchandise_id;
      const hasQty = parseFloat(r.quantity) > 0;
      const hasPrice = parseFloat(r.unit_price) >= 0;
      return hasName && hasQty && hasPrice;
    });

    if (validRows.length === 0) { setError('يرجى إضافة بند واحد على الأقل بكمية وسعر'); return; }
    if (isEditing && rows.some(row =>
      !validRows.includes(row) && (row.merchandise_id || row.custom_name.trim() || row.quantity || row.unit_price || row.unit)
    )) {
      setError('يرجى إكمال بيانات البنود أو حذف البنود غير المكتملة');
      return;
    }

    setSaving(true);
    try {
      const data = {
        date: date.trim(),
        notes: notes.trim() || undefined,
        items: validRows.map(r => ({
          merchandise_id: r.useCustom ? undefined : (r.merchandise_id ?? undefined),
          custom_name: r.useCustom ? r.custom_name.trim() : undefined,
          quantity: parseFloat(r.quantity),
          unit_price: parseFloat(r.unit_price),
          unit: r.unit || undefined,
        })),
      };
      if (isEditing) {
        await window.api.supplyInvoices.update(supplierId, Number(invoiceId), data);
      } else {
        await window.api.supplyInvoices.create({ ...data, supplier_id: supplierId });
      }
      navigate(supplierPath);
    } catch {
      setError('حدث خطأ أثناء حفظ الفاتورة');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-6 space-y-6">
      <Link to={supplierPath} className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-700 transition-colors">
        {supplier?.name}<ArrowRight size={16} />
      </Link>

      <div>
        <h1 className="text-2xl font-bold text-slate-900">{isEditing ? 'تعديل فاتورة التوريد' : 'فاتورة توريد جديدة'}</h1>
        {supplier && <p className="text-slate-500 text-sm mt-1">{supplier.name}</p>}
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="flex items-center gap-2 p-4 bg-red-50 text-red-700 rounded-xl text-sm border border-red-200">
            <AlertCircle size={16} /><span>{error}</span>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">التاريخ <span className="text-red-500">*</span></label>
            <input
              type="date"
              value={date}
              onChange={e => setDate(e.target.value)}
              className="w-full max-w-xs px-4 py-3 border border-slate-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all duration-200"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">ملاحظات</label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="ملاحظات اختيارية"
              className="w-full px-4 py-3 border border-slate-200 rounded-xl focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all duration-200 resize-none"
              rows={2}
            />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between p-4 border-b border-slate-100">
            <button type="button" onClick={() => setRows(rs => [...rs, newRow()])} className="flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 font-medium">
              <Plus size={16} />إضافة بند
            </button>
            <h2 className="text-base font-semibold text-slate-900">بنود فاتورة التوريد</h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="w-10 px-3 py-3"></th>
                  <th className="px-3 py-3 text-right font-medium">الصنف</th>
                  <th className="px-3 py-3 text-center font-medium w-28">الكمية</th>
                  <th className="px-3 py-3 text-center font-medium w-28">الوحدة</th>
                  <th className="px-3 py-3 text-center font-medium w-32">سعر الوحدة</th>
                  <th className="px-3 py-3 text-center font-medium w-36">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => {
                  const rowTotal = (parseFloat(row.quantity) || 0) * (parseFloat(row.unit_price) || 0);
                  return (
                    <tr key={row.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}>
                      <td className="px-3 py-2 text-center">
                        <button type="button" onClick={() => removeRow(row.id)} className="p-1 text-slate-300 hover:text-red-500 transition-colors rounded" title="حذف البند">
                          <Trash2 size={15} />
                        </button>
                      </td>
                      <td className="px-3 py-2">
                        {row.useCustom ? (
                          <div className="flex items-center gap-2">
                            <button type="button" onClick={() => updateRow(row.id, { useCustom: false, custom_name: '' })} className="text-xs text-blue-500 hover:text-blue-700 whitespace-nowrap">اختر من القائمة</button>
                            <input type="text" value={row.custom_name} onChange={e => updateRow(row.id, { custom_name: e.target.value })} placeholder="اسم الصنف" className="flex-1 px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-900" />
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button type="button" onClick={() => updateRow(row.id, { useCustom: true, merchandise_id: null })} className="text-xs text-blue-500 hover:text-blue-700 whitespace-nowrap">صنف مخصص</button>
                            <select value={row.merchandise_id ?? ''} onChange={e => updateRow(row.id, { merchandise_id: Number(e.target.value) || null })} className="flex-1 px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-900 bg-white">
                              <option value="">-- اختر صنف --</option>
                              {row.merchandise_id && !merchandise.some(m => m.id === row.merchandise_id) && (
                                <option value={row.merchandise_id}>صنف غير متاح</option>
                              )}
                              {merchandise.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                            </select>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <input type="number" min="0" step="0.01" value={row.quantity} onChange={e => updateRow(row.id, { quantity: e.target.value })} placeholder="0" className="w-full px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 text-center text-slate-900" />
                      </td>
                      <td className="px-3 py-2">
                        {(() => {
                          const item = !row.useCustom && row.merchandise_id
                            ? merchandise.find(m => m.id === row.merchandise_id)
                            : undefined;
                          const unitOptions = item?.units ?? [];
                          return unitOptions.length > 0 ? (
                            <select
                              value={row.unit}
                              onChange={e => updateRow(row.id, { unit: e.target.value })}
                              className="w-full px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 text-center text-slate-900 bg-white"
                            >
                              <option value="">--</option>
                              {row.unit && !unitOptions.some(u => u.unit === row.unit) && (
                                <option value={row.unit}>{row.unit}</option>
                              )}
                              {unitOptions.map(u => (
                                <option key={u.id} value={u.unit}>{u.unit}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={row.unit}
                              onChange={e => updateRow(row.id, { unit: e.target.value })}
                              placeholder="وحدة"
                              className="w-full px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 text-center text-slate-900"
                            />
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2">
                        <input type="number" min="0" step="0.01" value={row.unit_price} onChange={e => updateRow(row.id, { unit_price: e.target.value })} placeholder="0.00" className="w-full px-3 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 text-center text-slate-900" />
                      </td>
                      <td className="px-3 py-2 text-center font-semibold text-slate-800">{formatCurrency(rowTotal)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-100 border-t-2 border-slate-200">
                <tr>
                  <td colSpan={5} className="px-4 py-3 font-bold text-slate-700 text-right">الإجمالي الكلي</td>
                  <td className="px-4 py-3 text-center font-bold text-lg text-slate-900">{formatCurrency(grandTotal)} ج.م</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <div className="flex gap-4">
          <button type="submit" disabled={saving || !supplier} className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white font-bold py-3 rounded-xl transition-colors shadow-sm text-base">
            {saving ? 'جاري الحفظ...' : isEditing ? 'حفظ التعديلات' : 'حفظ فاتورة التوريد'}
          </button>
          <Link to={supplierPath} className="px-8 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium py-3 rounded-xl transition-colors text-center">إلغاء</Link>
        </div>
      </form>
    </div>
  );
}
