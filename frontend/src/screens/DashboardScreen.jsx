import { useCallback, useEffect, useState } from 'react';
import { ApiError, NetworkError, getDashboard } from '../api.js';
import { formatDateId, formatRupiah, expiryWindowLabel, splitBatchCode } from '../format.js';
import { stockLevelPercent } from '../stock.js';
import Icon from '../components/Icon.jsx';

function stockTone(usableStock) {
  return Number(usableStock) === 0 ? 'danger' : 'warning';
}

function BatchCode({ code }) {
  const { prefix, suffix } = splitBatchCode(code);
  return (
    <span className="batch-code" title={code}>
      {prefix}
      {suffix && <span className="batch-code-tail">{suffix}</span>}
    </span>
  );
}

export default function DashboardScreen({ session, onNavigate, onOpenItemBatches, onToast }) {
  const isAdmin = session.user.role === 'admin';
  const [days, setDays] = useState(3);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async (thresholdDays, { silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const result = await getDashboard({ days: thresholdDays });
      setData(result);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      const message = err instanceof NetworkError
        ? 'Tidak dapat terhubung. Periksa koneksi lalu coba lagi.'
        : 'Gagal memuat data dashboard. Coba muat ulang.';
      setError(message);
      if (silent && onToast) {
        onToast({ type: 'error', title: 'Gagal memuat ulang', message });
      }
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadDashboard(days);
  }, [days, loadDashboard]);

  const summary = data?.summary;
  const lowStockItems = data?.lowStockItems ?? [];
  const expiringSoonBatches = data?.expiringSoonBatches ?? [];
  const expiredBatches = data?.expiredBatches ?? [];
  const asOf = formatDateId(summary?.asOfDate);

  return (
    <div className="page-container dashboard-page">
      <div className="page-heading">
        <div>
          <h1>Dashboard</h1>
          <p className="lede">
            {summary?.asOfDate ? `Per ${asOf} · ` : ''}
            Prioritas stok kedaluwarsa, mendekati jatuh tempo, dan stok menipis.
          </p>
        </div>

        <div className="heading-actions">
          <div
            className="segmented-tabs"
            role="group"
            aria-label="Rentang peringatan kedaluwarsa"
          >
            {[3, 7, 14].map((option) => (
              <button
                key={option}
                type="button"
                className={`segmented-tab${days === option ? ' segmented-tab--active' : ''}`}
                aria-pressed={days === option}
                onClick={() => setDays(option)}
              >
                ≤ {option} hari
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => loadDashboard(days, { silent: Boolean(data) })}
            disabled={loading}
          >
            <Icon name="refresh" size={15} />
            {loading ? 'Memuat…' : 'Muat ulang'}
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => onNavigate('/receipts')}
          >
            <Icon name="plus" size={15} />
            Catat stok masuk
          </button>
        </div>
      </div>

      {error && (
        <div className="form-alert" role="alert">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="loading-panel" role="status">
          <span className="spinner spinner--dark" aria-hidden="true" />
          <span>Memuat ringkasan persediaan…</span>
        </div>
      ) : (
        <>
          <section className="summary-strip" aria-label="Ringkasan stok">
            <div className="summary-metric">
              <span className="summary-label">Barang aktif</span>
              <span className="summary-value">{summary?.totalActiveItems ?? 0}</span>
              <span className="summary-note">Per {asOf}</span>
            </div>
            <div className={`summary-metric${(summary?.lowStockCount ?? 0) > 0 ? ' summary-metric--warning' : ''}`}>
              <span className="summary-label">Stok menipis</span>
              <span className="summary-value">{summary?.lowStockCount ?? 0}</span>
              <span className="summary-note">
                dari {summary?.totalActiveItems ?? 0} barang aktif
              </span>
            </div>
            <div className={`summary-metric${(summary?.expiringSoonCount ?? 0) > 0 ? ' summary-metric--warning' : ''}`}>
              <span className="summary-label">Mendekati kedaluwarsa</span>
              <span className="summary-value">{summary?.expiringSoonCount ?? 0}</span>
              <span className="summary-note">batch dalam {expiryWindowLabel(days)}</span>
            </div>
            <div className={`summary-metric${(summary?.expiredRemainingCount ?? 0) > 0 ? ' summary-metric--danger' : ''}`}>
              <span className="summary-label">Kedaluwarsa bersisa</span>
              <span className="summary-value">{summary?.expiredRemainingCount ?? 0}</span>
              <span className="summary-note">batch menunggu pembuangan</span>
            </div>
          </section>

          <div className="priority-stack">
            {expiredBatches.length > 0 && (
              <section
                className="priority-section priority-section--danger"
                aria-labelledby="expired-heading"
              >
                <div className="section-head">
                  <div>
                    <div className="section-title-row">
                      <h2 id="expired-heading">Kedaluwarsa masih bersisa</h2>
                      <span className="status-label status-label--danger">Perlu dibuang</span>
                    </div>
                    <p>
                      Stok ini sudah tidak layak dipakai. Catat pembuangan agar saldo
                      fisik kembali akurat.
                    </p>
                  </div>
                  <div className="section-head-actions">
                    <button
                      type="button"
                      className="btn-danger btn-danger--sm"
                      onClick={() => onNavigate('/disposals')}
                    >
                      Catat pembuangan
                      <Icon name="arrowRight" size={14} />
                    </button>
                  </div>
                </div>

                <div className="table-wrap desktop-table" role="region" aria-label="Batch kedaluwarsa masih bersisa" tabIndex={0}>
                  <table className="data-table">
                    <caption className="sr-only">Batch kedaluwarsa masih bersisa</caption>
                    <thead>
                      <tr>
                        <th scope="col">Barang</th>
                        <th scope="col">Batch</th>
                        <th scope="col">Kedaluwarsa</th>
                        <th scope="col">Sisa fisik</th>
                        {isAdmin && <th scope="col">Harga beli</th>}
                        <th scope="col">Keterlambatan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {expiredBatches.map((batch) => (
                        <tr key={batch.id}>
                          <td>
                            <strong>{batch.itemName}</strong>
                            <span className="sub-cell mono">{batch.itemCode}</span>
                          </td>
                          <td className="batch-code-cell">
                            <BatchCode code={batch.batchCode} />
                          </td>
                          <td className="nowrap">{formatDateId(batch.expiresOn)}</td>
                          <td className="nowrap">
                            <strong>{batch.remainingQuantity}</strong> {batch.baseUnit}
                          </td>
                          {isAdmin && <td className="nowrap">{formatRupiah(batch.unitCost)}</td>}
                          <td>
                            <span className="badge badge--danger">
                              Lewat {batch.daysOverdue} hari
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="mobile-rows" aria-label="Batch kedaluwarsa masih bersisa">
                  {expiredBatches.map((batch) => (
                    <li key={batch.id} className="mobile-row">
                      <div className="mobile-row-head">
                        <strong>{batch.itemName}</strong>
                        <span className="mono">{batch.itemCode}</span>
                      </div>
                      <div className="mobile-row-metrics">
                        <div>
                          <span>Kedaluwarsa</span>
                          <strong>{formatDateId(batch.expiresOn)}</strong>
                        </div>
                        <div>
                          <span>Sisa fisik</span>
                          <strong>{batch.remainingQuantity} {batch.baseUnit}</strong>
                        </div>
                        {isAdmin && (
                          <div>
                            <span>Harga beli</span>
                            <strong>{formatRupiah(batch.unitCost)}</strong>
                          </div>
                        )}
                        <div>
                          <span>Batch</span>
                          <BatchCode code={batch.batchCode} />
                        </div>
                      </div>
                      <div className="mobile-row-foot">
                        <span className="badge badge--danger">Lewat {batch.daysOverdue} hari</span>
                        <button
                          type="button"
                          className="btn-table"
                          aria-label={`Catat pembuangan ${batch.itemName}`}
                          onClick={() => onNavigate('/disposals')}
                        >
                          Catat pembuangan
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="dashboard-split">
            <section
              className="priority-section priority-section--warning"
              aria-labelledby="expiring-heading"
            >
              <div className="section-head">
                <div>
                  <div className="section-title-row">
                    <h2 id="expiring-heading">Mendekati kedaluwarsa</h2>
                    <span className="status-label status-label--warning">
                      {expiringSoonBatches.length} batch
                    </span>
                  </div>
                  <p>
                    Batch layak yang jatuh tempo dalam {expiryWindowLabel(days)} ke depan,
                    terurut dari yang paling dekat.
                  </p>
                </div>
                <div className="section-head-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-secondary--sm"
                    onClick={() => onNavigate('/usages')}
                  >
                    Pemakaian FEFO
                    <Icon name="arrowRight" size={14} />
                  </button>
                </div>
              </div>

              {expiringSoonBatches.length === 0 ? (
                <div className="empty-state">
                  <strong>Tidak ada batch mendekati kedaluwarsa.</strong>
                  <p>Belum ada batch yang jatuh tempo dalam {expiryWindowLabel(days)} ke depan.</p>
                </div>
              ) : (
                <>
                  <div className="table-wrap desktop-table" role="region" aria-label="Batch mendekati kedaluwarsa" tabIndex={0}>
                    <table className="data-table">
                      <caption className="sr-only">Batch mendekati kedaluwarsa</caption>
                      <thead>
                        <tr>
                          <th scope="col">Barang</th>
                          <th scope="col">Batch</th>
                          <th scope="col">Kedaluwarsa</th>
                          <th scope="col">Sisa layak</th>
                          {isAdmin && <th scope="col">Harga beli</th>}
                          <th scope="col">Peringatan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {expiringSoonBatches.map((batch) => (
                          <tr key={batch.id}>
                            <td>
                              <strong>{batch.itemName}</strong>
                              <span className="sub-cell mono">{batch.itemCode}</span>
                            </td>
                            <td className="batch-code-cell">
                              <BatchCode code={batch.batchCode} />
                            </td>
                            <td className="nowrap">{formatDateId(batch.expiresOn)}</td>
                            <td className="nowrap">
                              <strong>{batch.remainingQuantity}</strong> {batch.baseUnit}
                            </td>
                            {isAdmin && <td className="nowrap">{formatRupiah(batch.unitCost)}</td>}
                            <td>
                              <span className="badge badge--warning">
                                {batch.daysUntilExpiry === 0 ? 'Hari ini' : `${batch.daysUntilExpiry} hari lagi`}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <ul className="mobile-rows" aria-label="Batch mendekati kedaluwarsa">
                    {expiringSoonBatches.map((batch) => (
                      <li key={batch.id} className="mobile-row">
                        <div className="mobile-row-head">
                          <strong>{batch.itemName}</strong>
                          <span className="mono">{batch.itemCode}</span>
                        </div>
                        <div className="mobile-row-metrics">
                          <div>
                            <span>Kedaluwarsa</span>
                            <strong>{formatDateId(batch.expiresOn)}</strong>
                          </div>
                          <div>
                            <span>Sisa layak</span>
                            <strong>{batch.remainingQuantity} {batch.baseUnit}</strong>
                          </div>
                          {isAdmin && (
                            <div>
                              <span>Harga beli</span>
                              <strong>{formatRupiah(batch.unitCost)}</strong>
                            </div>
                          )}
                          <div>
                            <span>Batch</span>
                            <BatchCode code={batch.batchCode} />
                          </div>
                        </div>
                        <div className="mobile-row-foot">
                          <span className="badge badge--warning">
                            {batch.daysUntilExpiry === 0 ? 'Hari ini' : `${batch.daysUntilExpiry} hari lagi`}
                          </span>
                          <button
                            type="button"
                            className="btn-table"
                            aria-label={`Pemakaian FEFO ${batch.itemName}`}
                            onClick={() => onNavigate('/usages')}
                          >
                            Pemakaian FEFO
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            <section className="priority-section" aria-labelledby="low-stock-heading">
              <div className="section-head">
                <div>
                  <div className="section-title-row">
                    <h2 id="low-stock-heading">Stok menipis</h2>
                    <span className="status-label status-label--warning">
                      {lowStockItems.length} barang
                    </span>
                  </div>
                  <p>
                    Barang aktif dengan stok layak di bawah atau sama dengan batas
                    minimum.
                  </p>
                </div>
                <div className="section-head-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-secondary--sm"
                    onClick={() => onNavigate('/items')}
                  >
                    Lihat semua barang
                    <Icon name="arrowRight" size={14} />
                  </button>
                </div>
              </div>

              {lowStockItems.length === 0 ? (
                <div className="empty-state">
                  <strong>Tidak ada stok menipis.</strong>
                  <p>Seluruh barang aktif masih berada di atas batas minimum.</p>
                </div>
              ) : (
                <>
                  <div className="table-wrap desktop-table" role="region" aria-label="Barang dengan stok menipis" tabIndex={0}>
                    <table className="data-table">
                      <caption className="sr-only">Barang dengan stok menipis</caption>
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
                        {lowStockItems.map((item) => {
                          const percent = stockLevelPercent(item.usableStock, item.minimumStock);
                          const tone = stockTone(item.usableStock);
                          return (
                            <tr key={item.id}>
                              <td>
                                <strong>{item.name}</strong>
                                <span className="sub-cell mono">{item.code}</span>
                              </td>
                              <td>
                                <div className={`stock-level stock-level--${tone}`}>
                                  <span className="stock-level-text">
                                    <strong>{item.usableStock}</strong> / {item.minimumStock} {item.baseUnit}
                                  </span>
                                  <span className="stock-level-track" aria-hidden="true">
                                    <span className="stock-level-fill" style={{ width: `${percent}%` }} />
                                  </span>
                                </div>
                              </td>
                              <td className="nowrap">
                                {item.physicalStock} {item.baseUnit}
                              </td>
                              <td>
                                <span className={`badge badge--${tone === 'danger' ? 'danger' : 'warning'}`}>
                                  {tone === 'danger' ? 'Habis' : 'Menipis'}
                                </span>
                              </td>
                              <td className="col-actions">
                                <button
                                  type="button"
                                  className="btn-table"
                                  aria-label={`Cek batch ${item.name}`}
                                  onClick={() => onOpenItemBatches(item.id)}
                                >
                                  Cek batch
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <ul className="mobile-rows" aria-label="Barang dengan stok menipis">
                    {lowStockItems.map((item) => (
                      <li key={item.id} className="mobile-row">
                        <div className="mobile-row-head">
                          <strong>{item.name}</strong>
                          <span className="mono">{item.code}</span>
                        </div>
                        <div className="mobile-row-metrics">
                          <div>
                            <span>Stok layak / minimum</span>
                            <strong>{item.usableStock} / {item.minimumStock} {item.baseUnit}</strong>
                          </div>
                          <div>
                            <span>Stok fisik</span>
                            <strong>{item.physicalStock} {item.baseUnit}</strong>
                          </div>
                        </div>
                        <div className="mobile-row-foot">
                          <span className={`badge badge--${Number(item.usableStock) === 0 ? 'danger' : 'warning'}`}>
                            {Number(item.usableStock) === 0 ? 'Habis' : 'Menipis'}
                          </span>
                          <button
                            type="button"
                            className="btn-table"
                            aria-label={`Cek batch ${item.name}`}
                            onClick={() => onOpenItemBatches(item.id)}
                          >
                            Cek batch
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
