import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusFirstInvalid } from '../a11y.js';
import { ApiError, NetworkError, getItemBatches, getItems, recordUsage } from '../api.js';
import { formatDateId, getBatchStatusMeta } from '../format.js';
import { resolveIdempotencyKey } from '../idempotency.js';
import Icon from '../components/Icon.jsx';

function quantityStepForScale(scale = 0) {
  if (!scale || scale <= 0) return '1';
  return `0.${'0'.repeat(scale - 1)}1`;
}

export default function UsageScreen({ session, onToast }) {
  const [items, setItems] = useState([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [itemsError, setItemsError] = useState('');

  const [selectedItemId, setSelectedItemId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [batchInfo, setBatchInfo] = useState(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [lastResult, setLastResult] = useState(null);

  const pendingKeyRef = useRef(null);
  const inFlightRef = useRef(false);
  const batchRequestRef = useRef(0);
  const formRef = useRef(null);
  const focusRequestedRef = useRef(false);
  useFocusFirstInvalid(fieldErrors, formRef, focusRequestedRef);

  const loadItems = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setItemsLoading(true);
    setItemsError('');
    try {
      const response = await getItems({
        status: 'active',
        sortBy: 'name',
        sortOrder: 'asc',
        limit: 100,
      });
      const list = response.data ?? [];
      setItems(list);
      setSelectedItemId((prev) => {
        if (prev && list.some((item) => item.id === prev)) return prev;
        return list[0]?.id ?? '';
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      setItemsError(
        err instanceof NetworkError
          ? 'Tidak dapat terhubung ke server.'
          : 'Gagal memuat daftar barang aktif.',
      );
    } finally {
      setItemsLoading(false);
    }
  }, []);

  const loadItemBatches = useCallback(async (itemId) => {
    const requestId = batchRequestRef.current + 1;
    batchRequestRef.current = requestId;
    if (!itemId) {
      setBatchInfo(null);
      setBatchLoading(false);
      return;
    }
    setBatchLoading(true);
    setBatchInfo(null);
    try {
      const data = await getItemBatches(itemId, { onlyRemaining: 'true' });
      if (requestId !== batchRequestRef.current) return;
      setBatchInfo(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      if (requestId !== batchRequestRef.current) return;
      setBatchInfo(null);
    } finally {
      if (requestId === batchRequestRef.current) setBatchLoading(false);
    }
  }, []);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  useEffect(() => {
    loadItemBatches(selectedItemId);
  }, [selectedItemId, loadItemBatches]);

  const selectedItem = items.find((item) => item.id === selectedItemId) ?? null;
  const usableBatches = (batchInfo?.batches ?? []).filter(
    (batch) => batch.status === 'LAYAK' || batch.status === 'MENDEKATI_KEDALUWARSA',
  );
  const expiredRemainingCount = (batchInfo?.batches ?? []).filter(
    (batch) => batch.status === 'KEDALUWARSA',
  ).length;
  const unit = selectedItem?.baseUnit ?? batchInfo?.item?.baseUnit ?? 'satuan';
  const usableStock = selectedItem?.usableStock ?? batchInfo?.item?.usableStock ?? '0';
  const physicalStock = selectedItem?.physicalStock ?? batchInfo?.item?.physicalStock ?? '0';
  const quantityScale = selectedItem?.quantityScale ?? 0;

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || inFlightRef.current || !selectedItem) return;

    const payload = {
      itemId: selectedItem.id,
      quantity: quantity.trim(),
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    const fingerprint = JSON.stringify(payload);
    const resolvedKey = resolveIdempotencyKey(pendingKeyRef.current, fingerprint);
    pendingKeyRef.current = resolvedKey;
    inFlightRef.current = true;

    setSubmitting(true);
    setFieldErrors({});
    setFormError('');

    try {
      const data = await recordUsage({
        token: session.token,
        usage: payload,
        idempotencyKey: resolvedKey.key,
      });
      pendingKeyRef.current = null;
      setLastResult({
        ...data,
        itemName: selectedItem.name,
        itemCode: selectedItem.code,
      });
      setQuantity('');
      setNote('');
      onToast?.({
        type: 'success',
        title: 'Pemakaian FEFO tersimpan',
        message: `-${data.quantity} ${data.unit} ${selectedItem.name} dialokasikan dari ${data.allocations.length} batch. Sisa layak: ${data.usableStock} ${data.unit}.`,
      });
      await Promise.all([loadItems({ silent: true }), loadItemBatches(selectedItem.id)]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      if (err instanceof NetworkError) {
        setFormError('Koneksi terputus. Kirim ulang dengan tombol Catat pemakaian FEFO untuk memakai Idempotency-Key yang sama.');
      } else if (err instanceof ApiError) {
        if (err.status < 500) pendingKeyRef.current = null;
        if (err.status === 400 && err.fields) {
          focusRequestedRef.current = true;
          setFieldErrors(err.fields);
        } else if (err.code === 'INSUFFICIENT_USABLE_STOCK') {
          const message = `Stok layak tidak mencukupi (tersedia ${usableStock} ${unit}). Permintaan ditolak dan saldo seluruh batch tetap utuh.`;
          setFormError(message);
          onToast?.({ type: 'error', title: 'Stok layak kurang', message });
        } else if (err.code === 'ITEM_INACTIVE') {
          setFormError('Barang ini sedang diarsipkan.');
        } else if (err.code === 'IDEMPOTENCY_CONFLICT') {
          setFormError('Isian berubah saat pengiriman ulang. Coba kirim kembali.');
        } else {
          setFormError('Gagal mencatat pemakaian FEFO. Periksa isian lalu coba lagi.');
        }
      } else {
        setFormError('Terjadi kesalahan tak terduga.');
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="page-container page-container--form">
      <div className="page-heading">
        <div>
          <h1>Pemakaian stok (FEFO)</h1>
          <p className="lede">
            Sistem memotong batch layak dengan kedaluwarsa terdekat dan menolak jika
            stok layak kurang.
          </p>
        </div>
      </div>

      <div className="receipt-grid">
        <div className="fefo-left-col">
          <section className="card form-card" aria-labelledby="usage-form-title">
            <div className="card-heading">
              <div>
                <h2 id="usage-form-title">Catat pemakaian barang</h2>
                <p>Batch kedaluwarsa otomatis dilewati oleh aturan FEFO.</p>
              </div>
            </div>

            {itemsError && <div className="form-alert" role="alert">{itemsError}</div>}
            {formError && <div className="form-alert" role="alert">{formError}</div>}

            <form ref={formRef} className="stack-form" onSubmit={handleSubmit} noValidate>
              <fieldset className="form-section">
                <legend>Barang &amp; stok</legend>
                <p className="form-section-note">
                  Pilih barang aktif. Stok layak adalah jumlah yang boleh dipakai FEFO.
                </p>
                <div className="field">
                  <label htmlFor="usage-item">Barang<span className="req" aria-hidden="true">*</span></label>
                  <select
                    id="usage-item"
                    value={selectedItemId}
                    disabled={itemsLoading || items.length === 0}
                    onChange={(event) => {
                      const nextItemId = event.target.value;
                      if (nextItemId === selectedItemId) return;
                      setSelectedItemId(nextItemId);
                      setBatchInfo(null);
                      setLastResult(null);
                      setFieldErrors({});
                      setFormError('');
                      pendingKeyRef.current = null;
                    }}
                    aria-required="true"
                    aria-invalid={Boolean(fieldErrors.itemId)}
                    aria-describedby={fieldErrors.itemId ? 'usage-item-error' : undefined}
                  >
                    {itemsLoading ? (
                      <option value="">Memuat daftar barang…</option>
                    ) : items.length === 0 ? (
                      <option value="">Belum ada barang aktif</option>
                    ) : (
                      items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.code} — {item.name} (layak: {item.usableStock} {item.baseUnit})
                        </option>
                      ))
                    )}
                  </select>
                  {fieldErrors.itemId && <p className="field-error" id="usage-item-error">{fieldErrors.itemId}</p>}
                  {selectedItem && (
                    <p className="field-hint">
                      Stok layak tersedia: <strong>{usableStock} {unit}</strong> · total fisik: {physicalStock} {unit}
                      {expiredRemainingCount > 0 && ` · ${expiredRemainingCount} batch kedaluwarsa dilewati`}.
                    </p>
                  )}
                </div>
              </fieldset>

              <fieldset className="form-section">
                <legend>Jumlah pemakaian</legend>
                <p className="form-section-note">
                  Jumlah ini akan dipotong lintas batch oleh server. Periksa pratinjau
                  urutan sebelum menyimpan.
                </p>
                <div className="field">
                  <label htmlFor="usage-qty">Jumlah<span className="req" aria-hidden="true">*</span></label>
                  <div className={`input-affix${fieldErrors.quantity ? ' input-affix--error' : ''}`}>
                    <input
                      id="usage-qty"
                      type="number"
                      min="0"
                      step={quantityStepForScale(quantityScale)}
                      inputMode={quantityScale > 0 ? 'decimal' : 'numeric'}
                      value={quantity}
                      onChange={(event) => {
                        setQuantity(event.target.value);
                        setFieldErrors((prev) => ({ ...prev, quantity: undefined }));
                        setFormError('');
                      }}
                      placeholder="0"
                      aria-required="true"
                      aria-invalid={Boolean(fieldErrors.quantity)}
                      aria-describedby={fieldErrors.quantity ? 'usage-qty-error' : undefined}
                    />
                    <span>{unit}</span>
                  </div>
                  {fieldErrors.quantity && <p className="field-error" id="usage-qty-error">{fieldErrors.quantity}</p>}
                </div>

                <div className="field field--spaced">
                  <label htmlFor="usage-note">Catatan (opsional)</label>
                  <input
                    id="usage-note"
                    type="text"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Contoh: Penyajian jam istirahat sesi 1"
                    maxLength={500}
                    aria-invalid={Boolean(fieldErrors.note)}
                    aria-describedby={fieldErrors.note ? 'usage-note-error' : undefined}
                  />
                  {fieldErrors.note && <p className="field-error" id="usage-note-error">{fieldErrors.note}</p>}
                </div>
              </fieldset>

              <button
                type="submit"
                className="btn-primary"
                disabled={submitting || !selectedItem}
              >
                {submitting && <span className="spinner" aria-hidden="true" />}
                {submitting ? 'Memproses FEFO…' : 'Catat pemakaian FEFO'}
              </button>
            </form>
          </section>

          {/* Pratinjau urutan batch FEFO */}
          <section className="card panel-card" aria-labelledby="fefo-preview-title">
            <div className="panel-header">
              <div>
                <h2 id="fefo-preview-title">Pratinjau urutan batch FEFO</h2>
                <p>
                  Urutan perkiraan berdasarkan kedaluwarsa terdekat. Alokasi final
                  dihitung server saat pemakaian disimpan.
                </p>
              </div>
            </div>

            {batchLoading ? (
              <div className="loading-panel" role="status">
                <span className="spinner spinner--dark" aria-hidden="true" />
                <span>Memuat urutan batch…</span>
              </div>
            ) : usableBatches.length === 0 ? (
              <div className="empty-state">
                <strong>Tidak ada batch layak tersedia.</strong>
                <p>Tambahkan stok melalui menu Stok Masuk terlebih dahulu.</p>
              </div>
            ) : (
              <ol className="fefo-preview-list">
                {usableBatches.map((batch, index) => {
                  const statusMeta = getBatchStatusMeta(batch.status);
                  return (
                    <li key={batch.id} className="fefo-preview-item">
                      <span className="fefo-rank">#{index + 1}</span>
                      <div className="fefo-preview-meta">
                        <strong className="mono">{batch.batchCode}</strong>
                        <span>Kedaluwarsa {formatDateId(batch.expiresOn)}</span>
                      </div>
                      <span className={`badge badge--${statusMeta.tone}`}>{statusMeta.label}</span>
                      <strong className="fefo-qty">
                        {batch.remainingQuantity} {unit}
                      </strong>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        {/* Panel konteks dan konfirmasi alokasi FEFO */}
        <aside
          className={`card balance-card${lastResult ? ' balance-card--success' : ''}`}
          aria-live="polite"
        >
          {lastResult ? (
            <>
              <span className="success-mark" aria-hidden="true">
                <Icon name="check" size={18} />
              </span>
              <p className="balance-caption">Sisa stok layak · {lastResult.itemName}</p>
              <p className="balance-number">
                {lastResult.usableStock}
                <span>{lastResult.unit}</span>
              </p>

              <p className="allocation-heading">Rincian batch terpotong</p>
              <ul className="allocation-list">
                {lastResult.allocations.map((alloc) => (
                  <li key={alloc.batchId}>
                    <div>
                      <strong className="mono">{alloc.batchCode}</strong>
                      <span>Exp {formatDateId(alloc.expiresOn)} · sisa {alloc.remainingQuantity}</span>
                    </div>
                    <strong className="allocation-delta">-{alloc.quantityUsed} {lastResult.unit}</strong>
                  </li>
                ))}
              </ul>

              <dl className="receipt-summary">
                <div>
                  <dt>Total dipakai</dt>
                  <dd>-{lastResult.quantity} {lastResult.unit}</dd>
                </div>
                <div>
                  <dt>Stok fisik tersisa</dt>
                  <dd>{lastResult.physicalStock} {lastResult.unit}</dd>
                </div>
              </dl>
            </>
          ) : selectedItem ? (
            <>
              <p className="balance-caption">Barang terpilih</p>
              <h2 className="context-title">{selectedItem.name}</h2>
              <p className="context-meta mono">{selectedItem.code}</p>
              <dl className="context-list">
                <div>
                  <dt>Stok layak</dt>
                  <dd>{usableStock} {unit}</dd>
                </div>
                <div>
                  <dt>Stok fisik</dt>
                  <dd>{physicalStock} {unit}</dd>
                </div>
                <div>
                  <dt>Batch layak</dt>
                  <dd>{batchLoading ? 'Memuat…' : `${usableBatches.length} batch`}</dd>
                </div>
                <div>
                  <dt>Batch kedaluwarsa</dt>
                  <dd>
                    {batchLoading
                      ? '—'
                      : expiredRemainingCount > 0
                        ? `${expiredRemainingCount} dilewati`
                        : 'Tidak ada'}
                  </dd>
                </div>
              </dl>
              <p className="balance-note">
                Pratinjau batch mengikuti data saat ini. Alokasi dan saldo akhir
                ditentukan server saat pemakaian disimpan.
              </p>
              <ol className="flow-list">
                <li>Pilih barang aktif</li>
                <li>Periksa urutan batch FEFO</li>
                <li>Masukkan jumlah &amp; simpan</li>
              </ol>
            </>
          ) : (
            <>
              <span className="balance-empty-icon" aria-hidden="true">
                <Icon name="usages" size={20} />
              </span>
              <p className="balance-caption">Belum ada pemakaian</p>
              <p className="balance-empty-copy">
                Setelah disimpan, rincian potongan per batch dan saldo terbaru akan
                muncul di sini.
              </p>
              <ol className="flow-list">
                <li>Pilih barang aktif</li>
                <li>Periksa urutan batch FEFO</li>
                <li>Masukkan jumlah &amp; simpan</li>
              </ol>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
