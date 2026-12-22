import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, setSession, getSession } from './api';
import { storage } from './storage';
import type { Me } from './types';

/* Magic-link sign-in, PKCE-style (server: lib/appLogin.js).
   1. requestLink(email): make a random verifier, keep it on the phone, send
      only its SHA-256 challenge with the login request.
   2. The emailed link opens lowballer://auth?code=… (src/app/auth.tsx).
   3. completeSignIn(code): trade code + verifier for a session token.
   The verifier is stored (not just held in memory) because the app may be
   killed while the user is in their mail app. */

const VERIFIER_KEY = 'lb_pkce_verifier';
const ANON: Me = { email: null, pro: false, configured: true, linkScan: 'off', freePreviews: { total: 1, left: 1 } };

const toB64Url = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}

type AuthState = {
  me: Me;
  loading: boolean;
  refresh: () => Promise<void>;
  requestLink: (email: string) => Promise<void>;
  completeSignIn: (code: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me>(ANON);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>('/api/me'));
    } catch {
      // Offline or server hiccup: keep what we had.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let live = true;
    api<Me>('/api/me')
      .then((m) => live && setMe(m))
      .catch(() => {})
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);

  const requestLink = useCallback(async (email: string) => {
    const verifier = toB64Url(bytesToB64(await Crypto.getRandomBytesAsync(48)));
    const challenge = toB64Url(
      await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 })
    );
    await storage.set(VERIFIER_KEY, verifier);
    await api('/api/auth/login', { body: { email: email.trim(), client: 'app', challenge } });
  }, []);

  const completeSignIn = useCallback(
    async (code: string) => {
      const verifier = await storage.get(VERIFIER_KEY);
      if (!verifier) throw new Error('This sign-in link was requested from another device or app install. Request a new one here.');
      const { session } = await api<{ session: string; email: string | null }>('/api/auth/token', { body: { code, verifier } });
      await setSession(session);
      await storage.remove(VERIFIER_KEY);
      await refresh();
    },
    [refresh]
  );

  const signOut = useCallback(async () => {
    if (await getSession()) {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    }
    await setSession(null);
    setMe(ANON);
    await refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ me, loading, refresh, requestLink, completeSignIn, signOut }),
    [me, loading, refresh, requestLink, completeSignIn, signOut]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
