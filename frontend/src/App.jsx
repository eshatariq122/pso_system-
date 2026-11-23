import { useState } from 'react';
import PosPage from './components/PosPage';
import ProductsPage from './components/ProductsPage';
import SalesPage from './components/SalesPage';
import StockHistoryPage from './components/StockHistoryPage';

const TABS = [
  { id: 'pos', label: 'New Sale' },
  { id: 'sales', label: 'Sales History' },
  { id: 'products', label: 'Products' },
  { id: 'stock', label: 'Stock History' },
];

export default function App() {
  const [view, setView] = useState('pos');

  return (
    <>
      <nav className="nav">
        <strong>💊 Pharmacy POS</strong>
        {TABS.map((t) => (
          <button
            key={t.id}
            className={view === t.id ? 'active' : ''}
            onClick={() => setView(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {view === 'pos' && <PosPage />}
      {view === 'sales' && <SalesPage />}
      {view === 'products' && <ProductsPage />}
      {view === 'stock' && <StockHistoryPage />}
    </>
  );
}