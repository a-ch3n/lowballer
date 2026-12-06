import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Button, Note, T } from '@/components/ui';
import { C, Space } from '@/constants/theme';
import { useAuth } from '@/lib/auth';

/* lowballer://auth?code=… — where the emailed sign-in link lands. */
export default function AuthScreen() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { completeSignIn } = useAuth();
  const [failed, setFailed] = useState<string | null>(null);
  const ran = useRef(false);
  const error = code ? failed : 'That link is missing its sign-in code. Request a new one.';

  useEffect(() => {
    if (ran.current || !code) return;
    ran.current = true;
    completeSignIn(code)
      .then(() => router.replace('/account'))
      .catch((e: Error) => setFailed(e.message));
  }, [code, completeSignIn]);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, padding: Space.xl, justifyContent: 'center', gap: Space.lg }}>
      {error ? (
        <>
          <T kind="h2">Sign-in didn’t work</T>
          <Note tone="warn">{error}</Note>
          <Button label="Back to Account" kind="light" onPress={() => router.replace('/account')} />
        </>
      ) : (
        <>
          <ActivityIndicator color={C.accentText} size="large" />
          <T kind="sub" style={{ textAlign: 'center' }}>Signing you in…</T>
        </>
      )}
    </View>
  );
}
