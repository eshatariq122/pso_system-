import { useState } from 'react';
import DashboardPage from './components/DashboardPage';
import PosPage from './components/PosPage';
import ProductsPage from './components/ProductsPage';
import SalesPage from './components/SalesPage';
import CustomersPage from './components/CustomersPage';
import StockHistoryPage from './components/StockHistoryPage';
import SuppliersPage from './components/SuppliersPage';
import PurchasesPage from './components/PurchasesPage';
import ExpiryPage from './components/ExpiryPage';

const TABS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'pos', label: 'New Sale' },
  { id: 'sales', label: 'Sales History' },
  { id: 'customers', label: 'Customers' },
  { id: 'products', label: 'Products' },
  { id: 'stock', label: 'Stock History' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'purchases', label: 'Purchases' },
  { id: 'expiry', label: 'Expiry' },
];

export default function App() {
  const [view, setView] = useState('pos');
  const [productsPreset, setProductsPreset] = useState(null);

  // go('products', { lowStock: true }) opens a tab with a ready-made filter
  const go = (id, preset = null) => {
    setProductsPreset(preset);
    setView(id);
  };

  return (
    <>
      <nav className="nav">
        <strong>💊 Pharmacy POS</strong>
        {TABS.map((t) => (
          <button
            key={t.id}
            className={view === t.id ? 'active' : ''}
            onClick={() => go(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {view === 'dashboard' && <DashboardPage onNavigate={go} />}
      {view === 'pos' && <PosPage />}
      {view === 'sales' && <SalesPage />}
      {view === 'customers' && <CustomersPage />}
      {view === 'products' && <ProductsPage initialLowStock={!!productsPreset?.lowStock} />}
      {view === 'stock' && <StockHistoryPage />}
      {view === 'suppliers' && <SuppliersPage />}
      {view === 'purchases' && <PurchasesPage />}
      {view === 'expiry' && <ExpiryPage />}
    </>
  );
}