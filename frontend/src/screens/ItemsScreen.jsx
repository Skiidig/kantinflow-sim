import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusFirstInvalid } from '../a11y.js';
import {
  ApiError,
  NetworkError,
  createItem,
  deleteItem,
  getItemBatches,
  getItems,
  updateItem,
} from '../api.js';
import { formatDateId, formatRupiah, getBatchStatusMeta } from '../format.js';
import { hasActiveItemFilters, resultSummary, stockLevelPercent } from '../stock.js';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';

const EMPTY_FORM = {
  code: '',
  name: '',
  baseUnit: '',
  minimumStock: '0',
  quantityScale: 0,
};

const SORT_OPTIONS = [
  { value: 'name:asc', label: 'Nama (A → Z)' },
  { value: 'name:desc', label: 'Nama (Z → A)' },
  { value: 'code:asc', label: 'Kode (A → Z)' },
  { value: 'usableStock:asc', label: 'Stok Layak (Terendah)' },
  { value: 'usableStock:desc', label: 'Stok Layak (Tertinggi)' },
  { value: 'createdAt:desc', label: 'Terbaru Ditambahkan' },
];

export default function ItemsScreen({
  session,
  initialBatchItemId,
  onClearInitialBatchItem,
  onToast,
}) {
  const isAdmin = session.user.role === 'admin';

  // Filter, sort & pagination state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [lowStockFilter, setLowStockFilter] = useState('');
  const [sortOption, setSortOption] = useState('name:asc');
  const [page, setPage] = useState(1);
  const limit = 10;

  // Data state
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create/Edit modal state
  const [modalMode, setModalMode] = useState(null); // null | 'create' | 'edit'
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Delete/Archive confirm modal state
  const [confirmItem, setConfirmItem] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Batch detail modal state
  const [batchItemId, setBatchItemId] = useState(initialBatchItemId ?? null);
  const [onlyRemaining, setOnlyRemaining] = useState(false);
  const [batchData, setBatchData] = useState(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState('');
  const formRef = useRef(null);
  const focusRequestedRef = useRef(false);
  const itemsRequestRef = useRef(0);
  const batchesRequestRef = useRef(0);
  useFocusFirstInvalid(fieldErrors, formRef, focusRequestedRef);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (initialBatchItemId) {
      setBatchItemId(initialBatchItemId);
      onClearInitialBatchItem?.();
    }
  }, [initialBatchItemId, onClearInitialBatchItem]);

  const loadItems = useCallback(async () => {
    const requestId = itemsRequestRef.current + 1;
    itemsRequestRef.current = requestId;
    setLoading(true);
    setError('');
    const [sortBy, sortOrder] = sortOption.split(':');
    try {
      const response = await getItems({
        q: debouncedQuery,
        status: statusFilter,
        lowStock: lowStockFilter,
        sortBy,
        sortOrder,
        page,
        limit,
      });
      if (requestId !== itemsRequestRef.current) return;
      setItems(response.data ?? []);
      setMeta(response.meta ?? { page, limit, total: 0, totalPages: 0 });
    } catch (err) {
      if (requestId !== itemsRequestRef.current) return;
      if (err instanceof ApiError && err.status === 401) return;
      setError(
        err instanceof NetworkError
          ? 'Tidak dapat terhubung. Periksa koneksi lalu coba lagi.'
          : 'Gagal memuat daftar barang.',
      );
    } finally {
      if (requestId === itemsRequestRef.current) setLoading(false);
    }
  }, [debouncedQuery, statusFilter, lowStockFilter, sortOption, page, limit]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const loadBatches = useCallback(async (id, remainingOnly) => {
    if (!id) return;
    const requestId = batchesRequestRef.current + 1;
    batchesRequestRef.current = requestId;
    setBatchLoading(true);
    setBatchError('');
    try {
      const result = await getItemBatches(id, { onlyRemaining: remainingOnly ? 'true' : 'false' });
      if (requestId !== batchesRequestRef.current) return;
      setBatchData(result);
    } catch (err) {
      if (requestId !== batchesRequestRef.current) return;
      if (err instanceof ApiError && err.status === 401) return;
      setBatchError(
        err instanceof NetworkError
          ? 'Tidak dapat terhubung. Periksa koneksi lalu coba lagi.'
          : 'Gagal memuat daftar batch barang ini.',
      );
    } finally {
      if (requestId === batchesRequestRef.current) setBatchLoading(false);
    }
  }, []);

  useEffect(() => {
    if (batchItemId) {
      loadBatches(batchItemId, onlyRemaining);
    } else {
      setBatchData(null);
      setBatchError('');
    }
  }, [batchItemId, onlyRemaining, loadBatches]);

  function openCreateModal() {
    setModalMode('create');
    setEditingItem(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError('');
  }

  function openEditModal(item) {
    setModalMode('edit');
    setEditingItem(item);
    setForm({
      code: item.code ?? '',
      name: item.name ?? '',
      baseUnit: item.baseUnit ?? '',
      minimumStock: item.minimumStock ?? '0',
      quantityScale: item.quantityScale ?? 0,
    });
    setFieldErrors({});
    setFormError('');
  }

  function closeFormModal() {
    if (saving) return;
    setModalMode(null);
    setEditingItem(null);
  }

  const filtersActive = hasActiveItemFilters({
    search: searchInput,
    status: statusFilter,
    lowStock: lowStockFilter,
    sort: sortOption,
  });

  function resetFilters() {
    setSearchInput('');
    setDebouncedQuery('');
    setStatusFilter('all');
    setLowStockFilter('');
    setSortOption('name:asc');
    setPage(1);
  }

  function updateFormField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setFormError('');
  }

  async function handleSaveItem(event) {
    event.preventDefault();
    if (saving) return;

    const payload = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      baseUnit: form.baseUnit.trim(),
      minimumStock: String(form.minimumStock).trim(),
      quantityScale: Number(form.quantityScale),
    };

    setSaving(true);
    setFieldErrors({});
    setFormError('');

    try {
      if (modalMode === 'create') {
        const created = await createItem(payload);
        onToast({
          type: 'success',
          title: 'Barang ditambahkan',
          message: `${created.name} (${created.code}) berhasil disimpan.`,
        });
      } else if (editingItem) {
        const updated = await updateItem(editingItem.id, payload);
        onToast({
          type: 'success',
          title: 'Barang diperbarui',
          message: `${updated.name} (${updated.code}) berhasil diperbarui.`,
        });
      }
      setModalMode(null);
      setEditingItem(null);
      await loadItems();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      if (err instanceof NetworkError) {
        setFormError('Tidak dapat terhubung. Periksa koneksi lalu coba lagi.');
      } else if (err instanceof ApiError) {
        if (err.fields) {
          focusRequestedRef.current = true;
          setFieldErrors(err.fields);
        }
        if (err.code === 'ITEM_CODE_EXISTS') {
          setFormError('Kode barang sudah digunakan oleh barang lain.');
        } else if (err.status === 403) {
          setFormError('Hanya admin yang dapat mengelola data barang.');
        } else if (!err.fields) {
          setFormError('Gagal menyimpan data barang.');
        }
      } else {
        setFormError('Terjadi kesalahan tak terduga.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteOrArchive() {
    if (!confirmItem || deleting) return;
    setDeleting(true);
    try {
      const result = await deleteItem(confirmItem.id);
      if (result.action === 'DELETED') {
        onToast({
          type: 'success',
          title: 'Barang dihapus permanen',
          message: `${confirmItem.name} tidak memiliki riwayat stok dan berhasil dihapus.`,
        });
      } else {
        onToast({
          type: 'info',
          title: 'Barang diarsipkan',
          message: `${confirmItem.name} memiliki riwayat transaksi sehingga diarsipkan (nonaktif).`,
        });
      }
      setConfirmItem(null);
      await loadItems();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      if (err instanceof ApiError && err.code === 'ITEM_HAS_STOCK') {
        onToast({
          type: 'error',
          title: 'Tidak dapat diarsipkan',
          message: `${confirmItem.name} masih memiliki stok fisik (${confirmItem.physicalStock} ${confirmItem.baseUnit}). Nolkan stok terlebih dahulu.`,
        });
      } else {
        onToast({
          type: 'error',
          title: 'Aksi gagal',
          message: err instanceof NetworkError
            ? 'Koneksi terputus.'
            : 'Gagal menghapus atau mengarsipkan barang.',
        });
      }
      setConfirmItem(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleReactivate(item) {
    try {
      await updateItem(item.id, { isActive: true });
      onToast({
        type: 'success',
        title: 'Barang diaktifkan kembali',
        message: `${item.name} kembali aktif untuk operasional stok.`,
      });
      await loadItems();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      onToast({
        type: 'error',
        title: 'Gagal mengaktifkan',
        message: 'Tidak dapat mengaktifkan barang saat ini.',
      });
    }
  }

  return (
    <div className="page-container">
      <div className="page-heading">
        <div>
          <h1>Barang &amp; Batch</h1>
          <p className="lede">
            Cari barang, pantau stok layak dan fisik, lalu periksa detail batch.
          </p>
        </div>

        {isAdmin && (
          <div className="heading-actions">
            <button type="button" className="btn-primary" onClick={openCreateModal}>
              <Icon name="plus" size={16} />
              Tambah barang
            </button>
          </div>
        )}
      </div>

      {/* Filter & Search Toolbar */}
      <section className="card toolbar-card filter-bar" aria-label="Pencarian dan filter barang">
        <div className="toolbar-grid toolbar-grid--5">
          <div className="field toolbar-search">
            <label htmlFor="items-search">Cari nama atau kode</label>
            <input
              id="items-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Cari nama atau kode"
            />
          </div>

          <div className="field">
            <label htmlFor="items-status">Status</label>
            <select
              id="items-status"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">Semua status</option>
              <option value="active">Aktif</option>
              <option value="archived">Diarsipkan</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="items-lowstock">Kondisi stok</label>
            <select
              id="items-lowstock"
              value={lowStockFilter}
              onChange={(event) => {
                setLowStockFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Semua kondisi</option>
              <option value="true">Stok menipis saja</option>
              <option value="false">Stok aman</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="items-sort">Urutkan</label>
            <select
              id="items-sort"
              value={sortOption}
              onChange={(event) => {
                setSortOption(event.target.value);
                setPage(1);
              }}
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <button
              type="button"
              className="btn-ghost"
              onClick={resetFilters}
              disabled={!filtersActive}
            >
              <Icon name="refresh" size={14} />
              Reset filter
            </button>
          </div>
        </div>

        <p className="result-summary" role="status" aria-live="polite">
          {loading
            ? 'Memuat daftar barang…'
            : `${resultSummary(items.length, meta.total, 'barang')}${filtersActive ? ' sesuai filter' : ''}`}
        </p>
      </section>

      {error && (
        <div className="form-alert" role="alert">
          {error}
        </div>
      )}

      {/* Items Table */}
      <section className="card panel-card table-card">
        {loading ? (
          <div className="loading-panel" role="status">
            <span className="spinner spinner--dark" aria-hidden="true" />
            <span>Memuat daftar barang…</span>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <strong>Belum ada barang yang cocok.</strong>
            <p>Coba ubah kata kunci pencarian atau filter, atau tambahkan barang baru.</p>
            {filtersActive && (
              <button type="button" className="btn-secondary" onClick={resetFilters}>
                Reset filter
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="table-wrap" role="region" aria-label="Daftar barang" tabIndex={0}>
              <table className="data-table responsive-table">
                <caption className="sr-only">Daftar barang, stok layak, stok fisik, dan status</caption>
                <thead>
                  <tr>
                    <th scope="col">Barang</th>
                    <th scope="col">Stok layak / minimum</th>
                    <th scope="col">Stok fisik</th>
                    <th scope="col">Status</th>
                    <th className="col-actions" scope="col">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const percent = stockLevelPercent(item.usableStock, item.minimumStock);
                    const tone = Number(item.usableStock) === 0 ? 'danger' : 'warning';
                    return (
                      <tr
                        key={item.id}
                        className={!item.isActive ? 'row-muted' : undefined}
                      >
                        <td data-label="Barang">
                          <strong>{item.name}</strong>
                          <span className="sub-cell">
                            <span className="mono">{item.code}</span>
                            {item.quantityScale > 0 && (
                              <span> · {item.quantityScale} desimal</span>
                            )}
                          </span>
                        </td>
                        <td data-label="Stok layak / minimum">
                          <div className={`stock-level stock-level--${item.isLowStock ? tone : 'success'}`}>
                            <span className="stock-level-text">
                              <strong>{item.usableStock}</strong> / {item.minimumStock} {item.baseUnit}
                            </span>
                            <span className="stock-level-track" aria-hidden="true">
                              <span className="stock-level-fill" style={{ width: `${percent}%` }} />
                            </span>
                          </div>
                        </td>
                        <td data-label="Stok fisik" className="nowrap">
                          {item.physicalStock} {item.baseUnit}
                        </td>
                        <td data-label="Status">
                          <div className="badge-group">
                            {item.isActive ? (
                              <span className="badge badge--success">Aktif</span>
                            ) : (
                              <span className="badge badge--muted">Arsip</span>
                            )}
                            {item.isLowStock && (
                              <span className={`badge badge--${Number(item.usableStock) === 0 ? 'danger' : 'warning'}`}>
                                {Number(item.usableStock) === 0 ? 'Habis' : 'Menipis'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td data-label="Aksi" className="col-actions">
                          <div className="action-row">
                            <button
                              type="button"
                              className="btn-table btn-table--brand"
                              aria-label={`Lihat batch ${item.name}`}
                              onClick={() => {
                                setOnlyRemaining(false);
                                setBatchItemId(item.id);
                              }}
                            >
                              Detail batch
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  className="btn-table"
                                  aria-label={`Ubah ${item.name}`}
                                  onClick={() => openEditModal(item)}
                                >
                                  Ubah
                                </button>
                                {item.isActive ? (
                                  <button
                                    type="button"
                                    className="btn-table btn-table--danger"
                                    aria-label={`Hapus atau arsipkan ${item.name}`}
                                    onClick={() => setConfirmItem(item)}
                                  >
                                    Hapus/Arsip
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn-table"
                                    aria-label={`Aktifkan ${item.name}`}
                                    onClick={() => handleReactivate(item)}
                                  >
                                    Aktifkan
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pagination-bar">
              <p className="pagination-info">
                Total <strong>{meta.total}</strong> barang · Halaman{' '}
                <strong>{meta.totalPages === 0 ? 0 : meta.page}</strong> dari{' '}
                <strong>{meta.totalPages}</strong>
              </p>
              <div className="pagination-controls">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <Icon name="chevronLeft" size={14} />
                  Sebelumnya
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={meta.totalPages === 0 || page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Berikutnya
                  <Icon name="chevronRight" size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Modal Tambah / Ubah Barang (Admin) */}
      {modalMode && (
        <Modal labelledBy="item-modal-title" onClose={closeFormModal}>
            <div className="modal-header">
              <div>
                <h2 id="item-modal-title">
                  {modalMode === 'create' ? 'Tambah Barang Baru' : `Ubah ${editingItem?.name}`}
                </h2>
                <p className="modal-subtitle">
                  Lengkapi kode, satuan, dan batas stok minimum barang.
                </p>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={closeFormModal}
                aria-label="Tutup dialog"
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            {formError && <div className="form-alert" role="alert">{formError}</div>}

            <form ref={formRef} className="modal-form" onSubmit={handleSaveItem} noValidate>
              <fieldset className="form-section">
                <legend>Identitas barang</legend>
                <p className="form-section-note">
                  Nama dan kode ini yang akan muncul di dashboard, riwayat, dan laporan.
                </p>
                <div className="form-grid">
                  <div className="field field--full">
                    <label htmlFor="item-name">Nama barang<span className="req" aria-hidden="true">*</span></label>
                    <input
                      id="item-name"
                      type="text"
                      data-modal-initial-focus
                      value={form.name}
                      onChange={(event) => updateFormField('name', event.target.value)}
                      placeholder="Contoh: Susu Kotak Full Cream 250ml"
                      aria-required="true"
                      aria-invalid={Boolean(fieldErrors.name)}
                      aria-describedby={fieldErrors.name ? 'item-name-error' : undefined}
                    />
                    {fieldErrors.name && <p className="field-error" id="item-name-error">{fieldErrors.name}</p>}
                  </div>

                  <div className="field">
                    <label htmlFor="item-code">Kode barang<span className="req" aria-hidden="true">*</span></label>
                    <input
                      id="item-code"
                      type="text"
                      value={form.code}
                      onChange={(event) => updateFormField('code', event.target.value)}
                      placeholder="Contoh: SUSU-KOTAK"
                      aria-required="true"
                      aria-invalid={Boolean(fieldErrors.code)}
                      aria-describedby={`item-code-hint${fieldErrors.code ? ' item-code-error' : ''}`}
                    />
                    <p className="field-hint" id="item-code-hint">
                      Huruf, angka, titik, garis bawah, atau tanda hubung.
                    </p>
                    {fieldErrors.code && <p className="field-error" id="item-code-error">{fieldErrors.code}</p>}
                  </div>

                  <div className="field">
                    <label htmlFor="item-unit">Satuan dasar<span className="req" aria-hidden="true">*</span></label>
                    <input
                      id="item-unit"
                      type="text"
                      value={form.baseUnit}
                      onChange={(event) => updateFormField('baseUnit', event.target.value)}
                      placeholder="kotak, kg, liter, bungkus"
                      aria-required="true"
                      aria-invalid={Boolean(fieldErrors.baseUnit)}
                      aria-describedby={fieldErrors.baseUnit ? 'item-unit-error' : undefined}
                    />
                    {fieldErrors.baseUnit && <p className="field-error" id="item-unit-error">{fieldErrors.baseUnit}</p>}
                  </div>
                </div>
              </fieldset>

              <fieldset className="form-section">
                <legend>Stok &amp; ketelitian</legend>
                <p className="form-section-note">
                  Batas minimum memicu peringatan stok menipis di dashboard.
                </p>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="item-min">Batas stok minimum</label>
                    <input
                      id="item-min"
                      type="number"
                      min="0"
                      step="any"
                      value={form.minimumStock}
                      onChange={(event) => updateFormField('minimumStock', event.target.value)}
                      aria-invalid={Boolean(fieldErrors.minimumStock)}
                      aria-describedby={fieldErrors.minimumStock ? 'item-min-error' : undefined}
                    />
                    {fieldErrors.minimumStock && <p className="field-error" id="item-min-error">{fieldErrors.minimumStock}</p>}
                  </div>

                  <div className="field">
                    <label htmlFor="item-scale">Ketelitian satuan</label>
                    <select
                      id="item-scale"
                      value={form.quantityScale}
                      onChange={(event) => updateFormField('quantityScale', Number(event.target.value))}
                      aria-invalid={Boolean(fieldErrors.quantityScale)}
                      aria-describedby={fieldErrors.quantityScale ? 'item-scale-error' : undefined}
                    >
                      <option value={0}>0 - bilangan bulat (kotak, pcs)</option>
                      <option value={1}>1 - satu angka desimal (0,5)</option>
                      <option value={2}>2 - dua angka desimal (0,25 kg)</option>
                      <option value={3}>3 - tiga angka desimal (0,125 kg)</option>
                      <option value={4}>4 - empat angka desimal (0,0625 kg)</option>
                    </select>
                    {fieldErrors.quantityScale && <p className="field-error" id="item-scale-error">{fieldErrors.quantityScale}</p>}
                  </div>
                </div>
              </fieldset>

              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={closeFormModal} disabled={saving}>
                  Batal
                </button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving && <span className="spinner" aria-hidden="true" />}
                  {saving ? 'Menyimpan…' : modalMode === 'create' ? 'Simpan barang' : 'Simpan perubahan'}
                </button>
              </div>
            </form>
        </Modal>
      )}

      {/* Modal Konfirmasi Hapus / Arsip (Admin) */}
      {confirmItem && (
        <Modal
          className="modal-card--sm"
          labelledBy="confirm-delete-title"
          onClose={() => !deleting && setConfirmItem(null)}
        >
            <div className="modal-header">
              <div>
                <h2 id="confirm-delete-title">Hapus atau Arsipkan Barang?</h2>
                <p className="modal-subtitle">Tindakan mengikuti riwayat stok barang ini.</p>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => !deleting && setConfirmItem(null)}
                aria-label="Tutup dialog"
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            <p className="modal-copy">
              Anda akan menghapus <strong>{confirmItem.name}</strong> (<code>{confirmItem.code}</code>).
            </p>
            <ul className="modal-rules">
              <li>Jika barang <strong>belum memiliki riwayat stok</strong>, data akan dihapus permanen.</li>
              <li>Jika <strong>sudah memiliki riwayat</strong> dan stok fisik = 0, barang akan diarsipkan.</li>
              <li>Jika <strong>stok fisik masih tersisa ({confirmItem.physicalStock} {confirmItem.baseUnit})</strong>, aksi akan ditolak sistem.</li>
            </ul>

            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                data-modal-initial-focus
                onClick={() => setConfirmItem(null)}
                disabled={deleting}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={handleDeleteOrArchive}
                disabled={deleting}
              >
                {deleting && <span className="spinner" aria-hidden="true" />}
                {deleting ? 'Memproses…' : 'Lanjutkan'}
              </button>
            </div>
        </Modal>
      )}

      {/* Modal Detail Batch Barang */}
      {batchItemId && (
        <Modal
          className="modal-card--lg"
          labelledBy="batch-modal-title"
          onClose={() => setBatchItemId(null)}
        >
            <div className="modal-header">
              <div>
                <h2 id="batch-modal-title">
                  {batchData?.item ? `${batchData.item.name} (${batchData.item.code})` : 'Daftar Batch Barang'}
                </h2>
                <p className="modal-subtitle">Batch diurutkan sesuai aturan FEFO.</p>
              </div>
              <button
                type="button"
                className="modal-close"
                data-modal-initial-focus
                onClick={() => setBatchItemId(null)}
                aria-label="Tutup detail batch"
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            {batchData?.item && (
              <div className="batch-summary-strip">
                <div>
                  <span>Stok Layak</span>
                  <strong>{batchData.item.usableStock} {batchData.item.baseUnit}</strong>
                </div>
                <div>
                  <span>Stok Fisik</span>
                  <strong>{batchData.item.physicalStock} {batchData.item.baseUnit}</strong>
                </div>
                <div>
                  <span>Stok Minimum</span>
                  <strong>{batchData.item.minimumStock} {batchData.item.baseUnit}</strong>
                </div>
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={onlyRemaining}
                    onChange={(event) => setOnlyRemaining(event.target.checked)}
                  />
                  <span>Hanya yang bersisa</span>
                </label>
              </div>
            )}

            {batchError && <div className="form-alert" role="alert">{batchError}</div>}

            {batchLoading ? (
              <div className="loading-panel" role="status">
                <span className="spinner spinner--dark" aria-hidden="true" />
                <span>Memuat daftar batch…</span>
              </div>
            ) : (batchData?.batches?.length ?? 0) === 0 ? (
              <div className="empty-state">
                <strong>Belum ada batch untuk barang ini.</strong>
                <p>Catat penerimaan di menu Stok Masuk untuk menambahkan batch baru.</p>
              </div>
            ) : (
              <div className="table-wrap" role="region" aria-label="Daftar batch barang" tabIndex={0}>
                <table className="data-table responsive-table">
                  <caption className="sr-only">Daftar batch dengan urutan FEFO</caption>
                  <thead>
                    <tr>
                      <th scope="col">Batch</th>
                      <th scope="col">Tanggal masuk</th>
                      <th scope="col">Kedaluwarsa</th>
                      <th scope="col">Awal</th>
                      <th scope="col">Sisa</th>
                      {isAdmin && <th scope="col">Harga beli</th>}
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batchData.batches.map((batch) => {
                      const statusMeta = getBatchStatusMeta(batch.status);
                      return (
                        <tr
                          key={batch.id}
                          className={batch.status === 'HABIS' ? 'row-muted' : undefined}
                        >
                          <td data-label="Batch" className="mono">{batch.batchCode}</td>
                          <td data-label="Tanggal masuk">{formatDateId(batch.receivedOn)}</td>
                          <td data-label="Kedaluwarsa"><strong>{formatDateId(batch.expiresOn)}</strong></td>
                          <td data-label="Awal">{batch.initialQuantity} {batchData.item.baseUnit}</td>
                          <td data-label="Sisa"><span><strong>{batch.remainingQuantity}</strong> {batchData.item.baseUnit}</span></td>
                          {isAdmin && <td data-label="Harga beli">{formatRupiah(batch.unitCost)}</td>}
                          <td data-label="Status">
                            <span className={`badge badge--${statusMeta.tone}`}>
                              {statusMeta.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
        </Modal>
      )}
    </div>
  );
}
