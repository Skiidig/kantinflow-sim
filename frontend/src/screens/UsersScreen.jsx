import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusFirstInvalid } from '../a11y.js';
import { ApiError, NetworkError, createUser, getUsers, updateUser } from '../api.js';
import { formatDateTimeId, getRoleLabel } from '../format.js';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';

const INITIAL_FORM = {
  name: '',
  email: '',
  password: '',
  role: 'petugas',
};

export default function UsersScreen({ session, onToast }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const formRef = useRef(null);
  const focusRequestedRef = useRef(false);
  useFocusFirstInvalid(fieldErrors, formRef, focusRequestedRef);
  const [togglingId, setTogglingId] = useState(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getUsers({
        role: roleFilter,
        q: searchInput.trim(),
      });
      setUsers(data ?? []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      setError(
        err instanceof NetworkError
          ? 'Tidak dapat terhubung. Periksa koneksi lalu coba lagi.'
          : err instanceof ApiError && err.status === 403
            ? 'Halaman ini hanya dapat diakses oleh Admin.'
            : 'Gagal memuat daftar akun pengguna.',
      );
    } finally {
      setLoading(false);
    }
  }, [roleFilter, searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers();
    }, 200);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  function openCreateModal() {
    setForm(INITIAL_FORM);
    setFieldErrors({});
    setFormError('');
    setShowPassword(false);
    setCreateOpen(true);
  }

  function closeCreateModal() {
    if (submitting) return;
    setCreateOpen(false);
  }

  function updateField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
    setFormError('');
  }

  async function handleCreateUser(event) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setFieldErrors({});
    setFormError('');

    try {
      const created = await createUser({
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        role: form.role,
      });
      setForm(INITIAL_FORM);
      setCreateOpen(false);
      onToast({
        type: 'success',
        title: 'Akun berhasil dibuat',
        message: `${created.name} (${created.email}) siap digunakan untuk login.`,
      });
      await loadUsers();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      if (err instanceof NetworkError) {
        setFormError('Tidak dapat terhubung. Periksa koneksi lalu coba lagi.');
      } else if (err instanceof ApiError) {
        if (err.fields) {
          focusRequestedRef.current = true;
          setFieldErrors(err.fields);
        }
        if (err.code === 'EMAIL_EXISTS') {
          setFormError('Email tersebut sudah terdaftar.');
        } else if (!err.fields) {
          setFormError('Gagal membuat akun baru.');
        }
      } else {
        setFormError('Terjadi kesalahan tak terduga.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(user) {
    if (togglingId) return;
    setTogglingId(user.id);
    try {
      const updated = await updateUser(user.id, { isActive: !user.isActive });
      onToast({
        type: 'success',
        title: updated.isActive ? 'Akun diaktifkan' : 'Akun dinonaktifkan',
        message: `${updated.name} kini berstatus ${updated.isActive ? 'Aktif' : 'Nonaktif'}.`,
      });
      await loadUsers();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      onToast({
        type: 'error',
        title: 'Gagal mengubah status',
        message: err instanceof ApiError && err.code === 'CANNOT_DEACTIVATE_SELF'
          ? 'Anda tidak dapat menonaktifkan akun Anda sendiri.'
          : 'Gagal memperbarui status akun.',
      });
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="page-container">
      <div className="page-heading">
        <div>
          <h1>Akun Petugas</h1>
          <p className="lede">
            Kelola akun Admin dan Petugas kantin · Khusus Admin
          </p>
        </div>
        <div className="heading-actions">
          <button type="button" className="btn-primary" onClick={openCreateModal}>
            <Icon name="plus" size={16} />
            Tambah akun
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <section className="card toolbar-card filter-bar" aria-label="Pencarian dan filter akun">
        <div className="users-toolbar-row">
          <div className="field users-toolbar-search">
            <label htmlFor="users-search">Cari nama atau email</label>
            <input
              id="users-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Cari nama atau email…"
            />
          </div>
          <div className="field users-toolbar-role">
            <label htmlFor="users-role">Peran</label>
            <select
              id="users-role"
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value)}
            >
              <option value="">Semua peran</option>
              <option value="petugas">Petugas</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <p className="users-toolbar-count" role="status" aria-live="polite">
            {loading ? 'Memuat…' : `${users.length} akun ditampilkan`}
          </p>
        </div>
      </section>

      {error && <div className="form-alert" role="alert">{error}</div>}

      {/* Daftar Akun (Table-first) */}
      <section className="card panel-card table-card">
        {loading ? (
          <div className="loading-panel" role="status">
            <span className="spinner spinner--dark" aria-hidden="true" />
            <span>Memuat daftar akun…</span>
          </div>
        ) : users.length === 0 ? (
          <div className="empty-state">
            <strong>Tidak ada akun ditemukan.</strong>
            <p>Coba ubah filter pencarian, atau tambahkan akun petugas baru.</p>
            <button type="button" className="btn-primary" onClick={openCreateModal}>
              <Icon name="plus" size={16} />
              Tambah akun
            </button>
          </div>
        ) : (
          <div className="table-wrap" role="region" aria-label="Daftar akun petugas" tabIndex={0}>
            <table className="data-table responsive-table users-table">
              <caption className="sr-only">Daftar akun petugas, peran, status, dan tanggal dibuat</caption>
              <thead>
                <tr>
                  <th scope="col">Nama &amp; email</th>
                  <th scope="col">Peran</th>
                  <th scope="col">Status</th>
                  <th scope="col">Tanggal dibuat</th>
                  <th className="col-actions" scope="col">Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const isSelf = user.id === session.user.id;
                  return (
                    <tr key={user.id} className={!user.isActive ? 'row-muted' : undefined}>
                      <td data-label="Nama & email">
                        <strong>
                          {user.name ?? 'Tanpa nama'}
                          {isSelf && <span className="self-account-tag"> (Akun Anda)</span>}
                        </strong>
                        <span className="sub-cell">{user.email}</span>
                      </td>
                      <td data-label="Peran">
                        <span className={`badge badge--${user.role === 'admin' ? 'admin' : 'info'}`}>
                          {getRoleLabel(user.role)}
                        </span>
                      </td>
                      <td data-label="Status">
                        <span className={`badge badge--${user.isActive ? 'success' : 'muted'}`}>
                          {user.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td data-label="Tanggal dibuat" className="nowrap">
                        {formatDateTimeId(user.createdAt)}
                      </td>
                      <td data-label="Tindakan" className="col-actions">
                        <button
                          type="button"
                          className={`btn-table${user.isActive && !isSelf ? ' btn-table--danger' : !isSelf ? ' btn-table--brand' : ''}`}
                          disabled={isSelf || togglingId === user.id}
                          aria-label={
                            isSelf
                              ? 'Akun Anda tidak dapat dinonaktifkan'
                              : `${user.isActive ? 'Nonaktifkan' : 'Aktifkan'} ${user.name ?? user.email}`
                          }
                          title={isSelf ? 'Tidak dapat menonaktifkan akun sendiri' : undefined}
                          onClick={() => handleToggleActive(user)}
                        >
                          {togglingId === user.id
                            ? '…'
                            : isSelf
                              ? 'Sedang masuk'
                              : user.isActive
                                ? 'Nonaktifkan'
                                : 'Aktifkan'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {createOpen && (
        <Modal
          className="modal-card--sm"
          labelledBy="create-user-title"
          onClose={closeCreateModal}
        >
          <div className="modal-header">
            <div>
              <h2 id="create-user-title">Tambah akun baru</h2>
              <p className="modal-subtitle">
                Buat akun Admin atau Petugas beserta kata sandi awal.
              </p>
            </div>
            <button
              type="button"
              className="modal-close"
              onClick={closeCreateModal}
              aria-label="Tutup dialog"
            >
              <Icon name="close" size={16} />
            </button>
          </div>

          {formError && <div className="form-alert" role="alert">{formError}</div>}

          <form ref={formRef} className="modal-form" onSubmit={handleCreateUser} noValidate>
            <div className="field">
              <label htmlFor="user-name">Nama lengkap<span className="req" aria-hidden="true">*</span></label>
              <input
                id="user-name"
                type="text"
                data-modal-initial-focus
                value={form.name}
                onChange={(event) => updateField('name', event.target.value)}
                placeholder="Contoh: Siti Rahayu"
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? 'user-name-error' : undefined}
              />
              {fieldErrors.name && <p className="field-error" id="user-name-error">{fieldErrors.name}</p>}
            </div>

            <div className="field">
              <label htmlFor="user-email">Email<span className="req" aria-hidden="true">*</span></label>
              <input
                id="user-email"
                type="email"
                value={form.email}
                onChange={(event) => updateField('email', event.target.value)}
                placeholder="petugas@kantinflow.local"
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'user-email-error' : undefined}
              />
              {fieldErrors.email && <p className="field-error" id="user-email-error">{fieldErrors.email}</p>}
            </div>

            <div className="field">
              <label htmlFor="user-password">Kata sandi awal<span className="req" aria-hidden="true">*</span></label>
              <div className="password-input-wrap">
                <input
                  id="user-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => updateField('password', event.target.value)}
                  placeholder="Minimal 6 karakter"
                  aria-required="true"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'user-password-error' : undefined}
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  aria-pressed={showPassword}
                >
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} size={17} />
                </button>
              </div>
              {fieldErrors.password && <p className="field-error" id="user-password-error">{fieldErrors.password}</p>}
            </div>

            <div className="field">
              <label htmlFor="user-role">Peran<span className="req" aria-hidden="true">*</span></label>
              <select
                id="user-role"
                value={form.role}
                onChange={(event) => updateField('role', event.target.value)}
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.role)}
                aria-describedby={fieldErrors.role ? 'user-role-error' : undefined}
              >
                <option value="petugas">Petugas (operasional stok)</option>
                <option value="admin">Admin (akses penuh)</option>
              </select>
              {fieldErrors.role && <p className="field-error" id="user-role-error">{fieldErrors.role}</p>}
            </div>

            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={closeCreateModal} disabled={submitting}>
                Batal
              </button>
              <button type="submit" className="btn-primary" disabled={submitting}>
                {submitting && <span className="spinner" aria-hidden="true" />}
                {submitting ? 'Menyimpan…' : 'Simpan akun'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
