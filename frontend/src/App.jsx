import { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './components/AuthContext';
import LoginPage from './components/LoginPage';
import ChangePasswordDialog from './components/ChangePasswordDialog';
import Sidebar, { allowedIds } from './components/Sidebar';
import DashboardPage from './components/DashboardPage';
import PosPage from './components/PosPage';
import ShiftPage from './components/ShiftPage';
import ProductsPage from './components/ProductsPage';
import SalesPage from './components/SalesPage';
import CustomersPage from './components/CustomersPage';
import ReceivablesPage from './components/ReceivablesPage';
import StockHistoryPage from './components/StockHistoryPage';
import SuppliersPage from './components/SuppliersPage';
import PurchasesPage from './components/PurchasesPage';
import ExpiryPage from './components/ExpiryPage';
import AttendancePage from './components/AttendancePage';
import PerformancePage from './components/PerformancePage';
import ReportsPage from './components/ReportsPage';
import ExpensesPage from './components/ExpensesPage';
import StaffPage from './components/StaffPage';

function Shell() {
  const { user, loading, signOut, isAdmin } = useAuth();
  const [view, setView] = useState('pos');
  const [productsPreset, setProductsPreset] = useState(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false); // the menu drawer on phones

  // whoever logs in starts on the sales screen
  useEffect(() => {
    setView('pos');
    setProductsPreset(null);
    setMobileOpen(false);
  }, [user?.id]);

  if (loading) {
    return (
      <div className="login-wrap">
        <p className="muted">Loading...</p>
      </div>
    );
  }
  if (!user) return <LoginPage />;

  // go('products', { lowStock: true }) opens a page with a ready-made filter
  const go = (id, preset = null) => {
    setProductsPreset(preset);
    setView(id);
    setMobileOpen(false);
  };

  const current = allowedIds(isAdmin).includes(view) ? view : 'pos';

  return (
    <div className="app-shell">
      <Sidebar
        isAdmin={isAdmin}
        user={user}
        current={current}
        onGo={go}
        onPassword={() => setChangingPassword(true)}
        onSignOut={signOut}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="main">
        <div className="mobile-bar">
          <button onClick={() => setMobileOpen(true)} aria-label="Open menu">☰</button>
          <strong>💊 Pharmacy POS</strong>
        </div>

        {current === 'dashboard' && <DashboardPage onNavigate={go} />}
        {current === 'pos' && <PosPage />}
        {current === 'shift' && <ShiftPage />}
        {current === 'sales' && <SalesPage />}
        {current === 'customers' && <CustomersPage />}
        {current === 'receivables' && <ReceivablesPage />}
        {current === 'products' && <ProductsPage initialLowStock={!!productsPreset?.lowStock} />}
        {current === 'stock' && <StockHistoryPage />}
        {current === 'suppliers' && <SuppliersPage />}
        {current === 'purchases' && <PurchasesPage />}
        {current === 'expiry' && <ExpiryPage />}
        {current === 'attendance' && <AttendancePage />}
        {current === 'reports' && <ReportsPage />}
        {current === 'performance' && <PerformancePage />}
        {current === 'expenses' && <ExpensesPage />}
        {current === 'staff' && <StaffPage />}
      </div>

      {changingPassword && <ChangePasswordDialog onClose={() => setChangingPassword(false)} />}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}