import { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './components/AuthContext';
import LoginPage from './components/LoginPage';
import ChangePasswordDialog from './components/ChangePasswordDialog';
import DashboardPage from './components/DashboardPage';
import PosPage from './components/PosPage';
import ProductsPage from './components/ProductsPage';
import SalesPage from './components/SalesPage';
import CustomersPage from './components/CustomersPage';
import ReceivablesPage from './components/ReceivablesPage';
import StockHistoryPage from './components/StockHistoryPage';
import SuppliersPage from './components/SuppliersPage';
import PurchasesPage from './components/PurchasesPage';
import ExpiryPage from './components/ExpiryPage';
import StaffPage from './components/StaffPage';

// cashier: true = cashiers can see this tab. Everything else is for admins only.
const TABS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'pos', label: 'New Sale', cashier: true },
  { id: 'sales', label: 'Sales History', cashier: true },
  { id: 'customers', label: 'Customers', cashier: true },
  { id: 'receivables', label: 'Receivables' },
  { id: 'products', label: 'Products' },
  { id: 'stock', label: 'Stock History' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'purchases', label: 'Purchases' },
  { id: 'expiry', label: 'Expiry' },
  { id: 'staff', label: 'Staff' },
];

function Shell() {
  const { user, loading, signOut, isAdmin } = useAuth();
  const [view, setView] = useState('pos');
  const [productsPreset, setProductsPreset] = useState(null);
  const [changingPassword, setChangingPassword] = useState(false);

  // whoever logs in starts on the sales screen
  useEffect(() => {
    setView('pos');
    setProductsPreset(null);
  }, [user?.id]);

  if (loading) {
    return (
      <div className="login-wrap">
        <p className="muted">Loading...</p>
      </div>
    );
  }
  if (!user) return <LoginPage />;

  // go('products', { lowStock: true }) opens a tab with a ready-made filter
  const go = (id, preset = null) => {
    setProductsPreset(preset);
    setView(id);
  };

  const tabs = TABS.filter((t) => isAdmin || t.cashier);
  const current = tabs.some((t) => t.id === view) ? view : 'pos';

  return (
    <>
      <nav className="nav">
        <strong>💊 Pharmacy POS</strong>
        {tabs.map((t) => (
          <button
            key={t.id}
            className={current === t.id ? 'active' : ''}
            onClick={() => go(t.id)}
          >
            {t.label}
          </button>
        ))}
        <div className="nav-user">
          <span>{user.full_name}</span>
          <span className={`role ${user.role}`}>{user.role}</span>
          <button onClick={() => setChangingPassword(true)}>Password</button>
          <button onClick={signOut}>Log out</button>
        </div>
      </nav>

      {current === 'dashboard' && <DashboardPage onNavigate={go} />}
      {current === 'pos' && <PosPage />}
      {current === 'sales' && <SalesPage />}
      {current === 'customers' && <CustomersPage />}
      {current === 'receivables' && <ReceivablesPage />}
      {current === 'products' && <ProductsPage initialLowStock={!!productsPreset?.lowStock} />}
      {current === 'stock' && <StockHistoryPage />}
      {current === 'suppliers' && <SuppliersPage />}
      {current === 'purchases' && <PurchasesPage />}
      {current === 'expiry' && <ExpiryPage />}
      {current === 'staff' && <StaffPage />}

      {changingPassword && <ChangePasswordDialog onClose={() => setChangingPassword(false)} />}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}