import { useState } from 'react';
import PosPage from './components/PosPage';
import ProductsPage from './components/ProductsPage';

export default function App() {
  const [view, setView] = useState('pos');

  return (
    <>
      <nav className="nav">
        <strong>💊 Pharmacy POS</strong>
        <button className={view === 'pos' ? 'active' : ''} onClick={() => setView('pos')}>
          New Sale
        </button>
        <button className={view === 'products' ? 'active' : ''} onClick={() => setView('products')}>
          Products
        </button>
      </nav>
      {view === 'pos' ? <PosPage /> : <ProductsPage />}
    </>
  );
}