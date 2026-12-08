import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusFirstInvalid } from '../a11y.js';
import { ApiError, NetworkError, getItems, saveReceipt } from '../api.js';
import { addDaysToCalendarDate, buildBatchCodePreview, getOperationalDateString } from '../format.js';
import { resolveIdempotencyKey } from '../idempotency.js';
import Icon from '../components/Icon.jsx';

const formFieldNames = ['itemId', 'quantity', 'unitCost', 'receivedOn', 'expiresOn'];

function initialForm(itemId = '') {
  const today = getOperationalDateString();
  return {
    itemId,
    quantity: '',
    unitCost: '',
    receivedOn: today,
    expiresOn: addDaysToCalendarDate(today, 7),
  };
}

function shortId(value) {
  return value ? `${value.slice(0, 8)}…` : '—';
}

function quantityStepForScale(scale = 0) {
  if (!scale || scale <= 0) return '1';
  return `0.${'0'.repeat(scale - 1)}1`;
}

export default function ReceiptScreen({ session, onLogout, onToast }) {
  const [items, setItems] = useState([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [itemsError, setItemsError] = useState('');

  const [form, setForm] = useState(() => initialForm(''));
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [formNotice, setFormNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState(null);
  // Kode batch asli dari server setelah tersimpan; sebelumnya memakai pratinjau lokal.
  const [savedBatchCode, setSavedBatchCode] = useState('');
  const pendingKeyRef = useRef(null);
  const inFlightRef = useRef(false);
  const quantityRef = useRef(null);
  const formRef = useRef(null);
  const focusRequestedRef = useRef(false);
  useFocusFirstInvalid(fieldErrors, formRef, focusRequestedRef);

  const loadActiveItems = useCallback(async ({ silent = false } = {}) => {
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
      setForm((previous) => {
        if (previous.itemId && list.some((item) => item.id === previous.itemId)) {
          return previous;
        }
        return { ...previous, itemId: list[0]?.id ?? '' };
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return;
      setItemsError(
        error instanceof NetworkError
          ? 'Tidak dapat terhubung ke server. Pastikan backend berjalan di port 3000.'
          : 'Gagal memuat daftar barang aktif.',
      );
    } finally {
      setItemsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadActiveItems();
  }, [loadActiveItems]);

  const selectedItem = items.find((item) => item.id === form.itemId) ?? null;
  const currentUnit = selectedItem?.baseUnit ?? 'satuan';
  const quantityScale = selectedItem?.quantityScale ?? 0;
  // Pratinjau tampilan kode batch (server tetap pembuat final).
  const previewBatchCode = selectedItem ? buildBatchCodePreview(selectedItem.name) : '';
  const shownBatchCode = savedBatchCode || previewBatchCode;

  function updateField(name, value) {
    // Isian berubah: kode tersimpan dan konfirmasi sebelumnya tidak lagi
    // menggambarkan pengiriman berikutnya.
    setSavedBatchCode('');
    setReceipt(null);
    setForm((previous) => ({ ...previous, [name]: value }));
    setFieldErrors((previous) => {
      if (!previous[name]) return previous;
      const next = { ...previous };
      delete next[name];
      return next;
    });
    setFormError('');
    setFormNotice('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || inFlightRef.current) return;
    if (!selectedItem) {
      focusRequestedRef.current = true;
      setFieldErrors({ itemId: 'Pilih barang yang valid' });
      return;
    }

    const payload = {
      itemId: selectedItem.id,
      quantity: form.quantity.trim(),
      unitCost: form.unitCost.trim(),
      receivedOn: form.receivedOn,
      expiresOn: form.expiresOn,
    };
    const fingerprint = JSON.stringify(payload);

    if (receipt?.fingerprint === fingerprint) {
      setFieldErrors({});
      setFormError('');
      setFormNotice('Penerimaan dengan isian ini sudah tersimpan. Ubah isian untuk mencatat penerimaan lain.');
      return;
    }

    const resolvedKey = resolveIdempotencyKey(pendingKeyRef.current, fingerprint);
    pendingKeyRef.current = resolvedKey;
    inFlightRef.current = true;
    setSubmitting(true);
    setFieldErrors({});
    setFormError('');
    setFormNotice('');

    try {
      const data = await saveReceipt({
        token: session.token,
        receipt: payload,
        idempotencyKey: resolvedKey.key,
      });
      pendingKeyRef.current = null;
      setSavedBatchCode(data.batchCode);
      setReceipt({
        ...data,
        itemName: selectedItem.name,
        itemCode: selectedItem.code,
        batchCode: data.batchCode,
        quantity: payload.quantity,
        fingerprint,
      });
      onToast?.({
        type: 'success',
        title: 'Penerimaan tersimpan',
        message: `${selectedItem.name} (${data.batchCode}, +${payload.quantity} ${data.unit}) tercatat. Saldo kini ${data.stockBalance} ${data.unit}.`,
      });
      loadActiveItems({ silent: true });
    } catch (error) {
      if (error instanceof NetworkError) {
        setFormError(
          'Koneksi ke server terputus. Isian tetap aman. Kirim ulang dengan tombol Simpan penerimaan untuk memakai Idempotency-Key yang sama.',
        );
      } else if (error instanceof ApiError) {
        if (error.status === 401) {
          onLogout('Sesi Anda berakhir. Silakan masuk kembali.');
          return;
        }

        if (error.status >= 500) {
          setFormError(
            'Server gagal memproses penerimaan. Isian dipertahankan; kirim ulang dengan tombol Simpan penerimaan (kunci idempotensi tetap sama).',
          );
        } else {
          pendingKeyRef.current = null;
        }

        if (error.status === 400 && error.fields) {
          focusRequestedRef.current = true;
          setFieldErrors(error.fields);
          const unmapped = Object.keys(error.fields).filter((name) => !formFieldNames.includes(name));
          if (unmapped.length) setFormError('Periksa kembali isian penerimaan.');
          if (error.fields.quantity) quantityRef.current?.focus();
        } else if (error.status === 404) {
          setFormError('Barang yang dipilih tidak ditemukan. Muat ulang daftar barang.');
        } else if (error.status === 409) {
          setFormError(
            error.code === 'IDEMPOTENCY_CONFLICT'
              ? 'Isian berubah saat pengiriman diulang. Coba kirim ulang.'
              : 'Barang sedang diarsipkan dan tidak dapat menerima stok baru.',
          );
        } else if (error.status === 403) {
          setFormError('Akun ini tidak berwenang mencatat penerimaan stok.');
        } else if (error.status < 500) {
          setFormError('Penerimaan belum dapat disimpan. Periksa isian lalu coba lagi.');
        }
      } else {
        setFormError('Terjadi kesalahan tak terduga. Coba lagi.');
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
          <h1>Stok masuk</h1>
          <p className="lede">
            Catat penerimaan dari pemasok. Kode batch dibuat server setelah transaksi
            tersimpan.
          </p>
        </div>
        <div className="heading-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => loadActiveItems()}
            disabled={itemsLoading}
          >
            <Icon name="refresh" size={15} />
            {itemsLoading ? 'Memuat barang…' : 'Muat ulang barang'}
          </button>
        </div>
      </div>

      <div className="receipt-grid">
        <section className="card form-card" aria-labelledby="receipt-form-title">
          <div className="card-heading">
            <div>
              <h2 id="receipt-form-title">Detail penerimaan</h2>
              <p>Isi sesuai surat jalan atau nota dari pemasok.</p>
            </div>
          </div>

          {itemsError && <div className="form-alert" role="alert">{itemsError}</div>}
          {formError && <div className="form-alert" role="alert">{formError}</div>}
          {formNotice && <div className="notice notice--info" role="status">{formNotice}</div>}

          <form ref={formRef} className="receipt-form" onSubmit={handleSubmit} noValidate>
            <fieldset className="form-section">
              <legend>Barang &amp; batch</legend>
              <p className="form-section-note">
                Pilih barang aktif. Kode batch di bawah adalah pratinjau tampilan,
                bukan kode final.
              </p>
              <div className="form-grid">
                <div className="field field--full">
                  <label htmlFor="item">Barang<span className="req" aria-hidden="true">*</span></label>
                  <select
                    id="item"
                    name="itemId"
                    value={form.itemId}
                    disabled={itemsLoading || items.length === 0}
                    onChange={(event) => updateField('itemId', event.target.value)}
                    aria-required="true"
                    aria-invalid={Boolean(fieldErrors.itemId)}
                    aria-describedby={[
                      selectedItem ? 'item-hint' : null,
                      fieldErrors.itemId ? 'item-id-error' : null,
                    ].filter(Boolean).join(' ') || undefined}
                  >
                    {itemsLoading ? (
                      <option value="">Memuat daftar barang aktif…</option>
                    ) : items.length === 0 ? (
                      <option value="">Belum ada barang aktif - tambahkan di menu Barang</option>
                    ) : (
                      items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.code} — {item.name} ({item.baseUnit})
                        </option>
                      ))
                    )}
                  </select>
                  {fieldErrors.itemId && <p className="field-error" id="item-id-error">{fieldErrors.itemId}</p>}
                  {selectedItem && (
                    <p className="field-hint" id="item-hint">
                      Stok saat ini: <strong>{selectedItem.usableStock} {selectedItem.baseUnit}</strong> layak
                      {' · '}
                      {selectedItem.physicalStock} {selectedItem.baseUnit} fisik
                      {quantityScale > 0 ? ` · ketelitian ${quantityScale} desimal` : ' · bilangan bulat'}.
                    </p>
                  )}
                </div>

                <div className="field field--full">
                  <label htmlFor="batchCode">
                    {savedBatchCode ? 'Kode batch tersimpan' : 'Pratinjau kode batch'}
                  </label>
                  <input
                    id="batchCode"
                    name="batchCode"
                    type="text"
                    autoComplete="off"
                    className="input-locked"
                    value={shownBatchCode}
                    placeholder="Otomatis dibuat oleh sistem"
                    readOnly
                    title={shownBatchCode}
                    aria-readonly="true"
                    aria-invalid={Boolean(fieldErrors.batchCode)}
                    aria-describedby={[
                      'batch-code-hint',
                      fieldErrors.batchCode ? 'batchCode-error' : null,
                    ].filter(Boolean).join(' ')}
                  />
                  <p className="field-hint" id="batch-code-hint">
                    {savedBatchCode
                      ? 'Kode final dari server untuk penerimaan yang baru disimpan.'
                      : 'Perkiraan tampilan saja. Server membuat kode final saat penerimaan disimpan.'}
                  </p>
                  {fieldErrors.batchCode && (
                    <p className="field-error" id="batchCode-error">{fieldErrors.batchCode}</p>
                  )}
                </div>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Jumlah &amp; harga</legend>
              <p className="form-section-note">
                Masukkan jumlah dalam satuan barang dan harga beli per satuan.
              </p>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="quantity">Jumlah<span className="req" aria-hidden="true">*</span></label>
                  <div className={`input-affix${fieldErrors.quantity ? ' input-affix--error' : ''}`}>
                    <input
                      ref={quantityRef}
                      id="quantity"
                      name="quantity"
                      type="number"
                      min="0"
                      step={quantityStepForScale(quantityScale)}
                      inputMode={quantityScale > 0 ? 'decimal' : 'numeric'}
                      value={form.quantity}
                      onChange={(event) => updateField('quantity', event.target.value)}
                      placeholder="0"
                      aria-required="true"
                      aria-invalid={Boolean(fieldErrors.quantity)}
                      aria-describedby={fieldErrors.quantity ? 'quantity-error' : undefined}
                    />
                    <span>{currentUnit}</span>
                  </div>
                  {fieldErrors.quantity && (
                    <p className="field-error" id="quantity-error">{fieldErrors.quantity}</p>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="unitCost">Harga beli per {currentUnit}<span className="req" aria-hidden="true">*</span></label>
                  <div className={`input-affix input-affix--prefix${fieldErrors.unitCost ? ' input-affix--error' : ''}`}>
                    <span>Rp</span>
                    <input
                      id="unitCost"
                      name="unitCost"
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={form.unitCost}
                      onChange={(event) => updateField('unitCost', event.target.value)}
                      placeholder="4500"
                      aria-required="true"
                      aria-invalid={Boolean(fieldErrors.unitCost)}
                      aria-describedby={fieldErrors.unitCost ? 'unitCost-error' : undefined}
                    />
                  </div>
                  {fieldErrors.unitCost && (
                    <p className="field-error" id="unitCost-error">{fieldErrors.unitCost}</p>
                  )}
                </div>
              </div>
            </fieldset>

            <fieldset className="form-section">
              <legend>Tanggal</legend>
              <p className="form-section-note">
                Tanggal mengikuti waktu operasional WITA. Kedaluwarsa tidak boleh
                mendahului tanggal masuk.
              </p>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="receivedOn">Tanggal masuk<span className="req" aria-hidden="true">*</span></label>
                  <input
                    id="receivedOn"
                    name="receivedOn"
                    type="date"
                    value={form.receivedOn}
                    onChange={(event) => updateField('receivedOn', event.target.value)}
                    aria-required="true"
                    aria-invalid={Boolean(fieldErrors.receivedOn)}
                    aria-describedby={fieldErrors.receivedOn ? 'receivedOn-error' : undefined}
                  />
                  {fieldErrors.receivedOn && (
                    <p className="field-error" id="receivedOn-error">{fieldErrors.receivedOn}</p>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="expiresOn">Kedaluwarsa<span className="req" aria-hidden="true">*</span></label>
                  <input
                    id="expiresOn"
                    name="expiresOn"
                    type="date"
                    value={form.expiresOn}
                    onChange={(event) => updateField('expiresOn', event.target.value)}
                    aria-required="true"
                    aria-invalid={Boolean(fieldErrors.expiresOn)}
                    aria-describedby={fieldErrors.expiresOn ? 'expiresOn-error' : undefined}
                  />
                  {fieldErrors.expiresOn && (
                    <p className="field-error" id="expiresOn-error">{fieldErrors.expiresOn}</p>
                  )}
                </div>
              </div>
            </fieldset>

            <div className="form-actions">
              <button className="btn-primary" type="submit" disabled={submitting || !selectedItem}>
                {submitting && <span className="spinner" aria-hidden="true" />}
                {submitting ? 'Menyimpan…' : 'Simpan penerimaan'}
              </button>
              <p className="form-footnote">
                Dilindungi Idempotency-Key &amp; transaksi atomik (1 batch + 1 riwayat).
              </p>
            </div>
          </form>
        </section>

        <aside
          className={`card balance-card${receipt ? ' balance-card--success' : ''}`}
          aria-live="polite"
        >
          {receipt ? (
            <>
              <span className="success-mark" aria-hidden="true">
                <Icon name="check" size={18} />
              </span>
              <p className="balance-caption">Penerimaan tercatat · {receipt.itemName}</p>
              <p className="balance-number">
                {receipt.stockBalance}
                <span>{receipt.unit} fisik</span>
              </p>
              <dl className="receipt-summary">
                <div>
                  <dt>Kode batch final</dt>
                  <dd className="mono" title={receipt.batchCode}>{receipt.batchCode}</dd>
                </div>
                <div>
                  <dt>Kode barang</dt>
                  <dd className="mono">{receipt.itemCode}</dd>
                </div>
                <div>
                  <dt>Jumlah masuk</dt>
                  <dd>+{receipt.quantity} {receipt.unit}</dd>
                </div>
                <div>
                  <dt>ID transaksi</dt>
                  <dd className="mono" title={receipt.transactionId}>
                    {shortId(receipt.transactionId)}
                  </dd>
                </div>
              </dl>
              <p className="balance-note">Angka saldo berasal langsung dari transaksi atomik server.</p>
            </>
          ) : selectedItem ? (
            <>
              <p className="balance-caption">Barang terpilih</p>
              <h2 className="context-title">{selectedItem.name}</h2>
              <p className="context-meta mono">{selectedItem.code}</p>
              <dl className="context-list">
                <div>
                  <dt>Stok layak saat ini</dt>
                  <dd>{selectedItem.usableStock} {selectedItem.baseUnit}</dd>
                </div>
                <div>
                  <dt>Stok fisik</dt>
                  <dd>{selectedItem.physicalStock} {selectedItem.baseUnit}</dd>
                </div>
                <div>
                  <dt>Batas minimum</dt>
                  <dd>{selectedItem.minimumStock} {selectedItem.baseUnit}</dd>
                </div>
                <div>
                  <dt>Ketelitian</dt>
                  <dd>{quantityScale > 0 ? `${quantityScale} angka desimal` : 'Bilangan bulat'}</dd>
                </div>
              </dl>
              <p className="balance-note">
                Angka ini mengikuti daftar barang saat dimuat. Saldo setelah simpan
                berasal dari respons server.
              </p>
              <ol className="flow-list">
                <li>Isi jumlah &amp; harga</li>
                <li>Periksa tanggal batch</li>
                <li>Simpan &amp; cocokkan saldo</li>
              </ol>
            </>
          ) : (
            <>
              <span className="balance-empty-icon" aria-hidden="true">
                <Icon name="receipts" size={20} />
              </span>
              <p className="balance-caption">Belum ada barang dipilih</p>
              <p className="balance-empty-copy">
                Pilih barang aktif untuk melihat stok saat ini. Saldo final muncul
                setelah penerimaan disimpan.
              </p>
              <ol className="flow-list">
                <li>Pilih barang aktif</li>
                <li>Isi detail batch &amp; harga</li>
                <li>Simpan &amp; periksa saldo</li>
              </ol>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
