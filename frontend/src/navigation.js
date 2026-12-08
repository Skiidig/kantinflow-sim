export const NAV_GROUPS = [
  {
    label: 'Operasional',
    items: [
      { path: '/dashboard', label: 'Dashboard', shortLabel: 'Beranda', icon: 'dashboard' },
      { path: '/items', label: 'Barang & Batch', shortLabel: 'Barang', icon: 'items' },
      { path: '/receipts', label: 'Stok Masuk', shortLabel: 'Masuk', icon: 'receipts' },
      { path: '/usages', label: 'Pemakaian FEFO', shortLabel: 'FEFO', icon: 'usages' },
      { path: '/disposals', label: 'Pembuangan', shortLabel: 'Buang', icon: 'disposals' },
      { path: '/transactions', label: 'Riwayat Stok', shortLabel: 'Riwayat', icon: 'transactions' },
    ],
  },
  {
    label: 'Administrasi',
    adminOnly: true,
    items: [
      { path: '/users', label: 'Akun Petugas', shortLabel: 'Petugas', icon: 'users', adminOnly: true },
      { path: '/reports/disposals', label: 'Laporan Biaya', shortLabel: 'Laporan', icon: 'reports', adminOnly: true },
    ],
  },
];

export function routeLabel(path) {
  return NAV_GROUPS.flatMap((group) => group.items).find((item) => item.path === path)?.label
    ?? 'Dashboard';
}
