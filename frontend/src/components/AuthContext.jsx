import { createContext, useContext, useEffect, useState } from 'react';
import { getToken, setToken, getMe, login as apiLogin, logout as apiLogout } from '../api';

const AuthContext = createContext(null);

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // on page load: if we have a saved login, check it is still good
  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    getMe()
      .then(setUser)
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  // any request that comes back "not logged in" sends the person to the login screen
  useEffect(() => {
    const onExpired = () => {
      setToken(null);
      setUser(null);
    };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  const startWith = (result) => {
    setToken(result.token);
    setUser(result.user);
  };

  const signIn = async (username, password) => startWith(await apiLogin(username, password));

  const signOut = async () => {
    try {
      await apiLogout();
    } catch {
      // even if the server cannot be reached, leave this screen
    }
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, signIn, startWith, signOut, isAdmin: user?.role === 'admin' }}
    >
      {children}
    </AuthContext.Provider>
  );
}