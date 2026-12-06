import { useState, useEffect } from 'react';
import ClockButton from './ClockButton';

// The whole menu in one place. cashier: true = cashiers can see the item. Everything else is admin-only.
// To add a page later, add one line here (and one line in App.jsx).
export const NAV = [
  {
    group: null,
    items: [{ id: 'dashboard', label: 'Dashboard', icon: '📊' }],
  },
  {
    group: 'Sales',
    items: [
      { id: 'pos', label: 'New Sale', icon: '🛒', cashier: true },
      { id: 'shift', label: 'Shift', icon: '🧰', cashier: true },
      { id: 'sales', label: 'Sales History', icon: '🧾', cashier: true },
    ],
  },
  {
    group: 'Customers',
    items: [
      { id: 'customers', label: 'Customers', icon: '👥', cashier: true },
      { id: 'receivables', label: 'Receivables', icon: '💰' },
    ],
  },
  {
    group: 'Inventory',
    items: [
      { id: 'products', label: 'Products', icon: '📦' },
      { id: 'stock', label: 'Stock History', icon: '📜' },
      { id: 'suppliers', label: 'Suppliers', icon: '🚚' },
      { id: 'purchases', label: 'Purchases', icon: '📥' },
      { id: 'expiry', label: 'Expiry', icon: '⏳' },
    ],
  },
    {
    group: 'Reports',
    items: [
      { id: 'reports', label: 'Sales Reports', icon: '📈' },
      { id: 'performance', label: 'Employee Performance', icon: '🏆' },
      { id: 'expenses', label: 'Expenses', icon: '💸' },
    ],
  },
  {
    group: 'Team',
    items: [
      { id: 'attendance', label: 'Attendance', icon: '🕒', cashier: true },
      { id: 'staff', label: 'Staff & Security', icon: '🛡️' },
    ],
  },
];

// only the items this person is allowed to see (empty groups disappear)
export const visibleGroups = (isAdmin) =>
  NAV.map((g) => ({ ...g, items: g.items.filter((i) => isAdmin || i.cashier) })).filter(
    (g) => g.items.length > 0
  );

export const allowedIds = (isAdmin) => visibleGroups(isAdmin).flatMap((g) => g.items.map((i) => i.id));

// remember the menu's state (collapsed or not) in the browser
const read = (key, fallback) => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // not important if the browser refuses
  }
};

export default function Sidebar({ isAdmin, user, current, onGo, onPassword, onSignOut, mobileOpen, onCloseMobile }) {
  const [compact, setCompact] = useState(() => read('pos_nav_compact', false)); // icons only
  const [closed, setClosed] = useState(() => read('pos_nav_closed_groups', {})); // folded sections

  useEffect(() => write('pos_nav_compact', compact), [compact]);
  useEffect(() => write('pos_nav_closed_groups', closed), [closed]);

  const groups = visibleGroups(isAdmin);

  // when you go to a page, unfold the section it lives in
  useEffect(() => {
    const g = groups.find((x) => x.items.some((i) => i.id === current));
    if (g && g.group && closed[g.group]) setClosed((c) => ({ ...c, [g.group]: false }));
  }, [current]);

  return (
    <>
      {mobileOpen && <div className="side-backdrop" onClick={onCloseMobile} />}

      <aside className={`sidebar ${compact ? 'compact' : ''} ${mobileOpen ? 'open' : ''}`}>
        <div className="side-brand">
          <span className="side-logo">💊</span>
          {!compact && <strong>Pharmacy POS</strong>}
          <button
            className="side-toggle"
            onClick={() => setCompact((c) => !c)}
            title={compact ? 'Expand the menu' : 'Shrink the menu to icons'}
          >
            {compact ? '»' : '«'}
          </button>
        </div>

        <nav className="side-nav">
          {groups.map((g) => {
            const folded = g.group && closed[g.group] && !compact;
            return (
              <div className="side-group" key={g.group || 'top'}>
                {g.group && !compact && (
                  <button
                    className="side-group-title"
                    onClick={() => setClosed({ ...closed, [g.group]: !closed[g.group] })}
                  >
                    <span>{g.group}</span>
                    <span>{closed[g.group] ? '▸' : '▾'}</span>
                  </button>
                )}
                {g.group && compact && <div className="side-divider" />}
                {!folded &&
                  g.items.map((i) => (
                    <button
                      key={i.id}
                      className={`side-item ${current === i.id ? 'active' : ''}`}
                      onClick={() => onGo(i.id)}
                      title={i.label}
                    >
                      <span className="side-icon">{i.icon}</span>
                      {!compact && <span>{i.label}</span>}
                    </button>
                  ))}
              </div>
            );
          })}
        </nav>

        <div className="side-user">
          {!compact && (
            <div className="side-user-name">
              <span>{user.full_name}</span>
              <span className={`role ${user.role}`}>{user.role}</span>
            </div>
          )}
          <ClockButton refreshOn={current} compact={compact} />
          <button onClick={onPassword} title="Change password">
            {compact ? '🔑' : '🔑 Change password'}
          </button>
          <button onClick={onSignOut} title="Log out">
            {compact ? '🚪' : '🚪 Log out'}
          </button>
        </div>
      </aside>
    </>
  );
}