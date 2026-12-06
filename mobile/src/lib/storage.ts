import * as SecureStore from 'expo-secure-store';

/* Small secrets (session token, PKCE verifier) in the iOS Keychain /
   Android Keystore. storage.web.ts is the web fallback (dev preview only). */
export const storage = {
  get: (key: string) => SecureStore.getItemAsync(key),
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  remove: (key: string) => SecureStore.deleteItemAsync(key),
};
