import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Field, Note, Row, T } from '@/components/ui';
import { C, Space } from '@/constants/theme';
import { API_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { money } from '@/lib/format';

export default function AccountScreen() {
  const { me, loading, requestLink, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await requestLink(email);
      setSentTo(email.trim());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: Space.lg, gap: Space.lg, paddingTop: Platform.OS === 'web' ? 72 : Space.lg }}>
        <T kind="title">Account</T>

        {me.email ? (
          <Card style={{ gap: Space.sm }}>
            <T kind="label">Signed in</T>
            <T kind="h2">{me.email}</T>
            <Row l="Plan" v={me.pro ? 'Pro · unlimited' : `${money(me.unlockPrice)} per result`} bold color={me.pro ? C.accentText : undefined} />
            {!me.pro && (
              <Note>Pro is $30/mo for unlimited appraisals. In-app purchase is coming in the next build — for now you can start it on the web.</Note>
            )}
            {!me.pro && <Button label="Go Pro on lowballer.org" kind="ghost" onPress={() => WebBrowser.openBrowserAsync(`${API_URL}/`)} />}
            <Button label="Sign out" kind="ghost" onPress={signOut} />
          </Card>
        ) : sentTo ? (
          <Card style={{ gap: Space.sm }}>
            <T kind="h2">Check your email</T>
            <T kind="sub">We sent a sign-in link to {sentTo}. Open it on this phone — it brings you straight back here. It expires in 15 minutes.</T>
            <Button label="Use a different email" kind="ghost" onPress={() => setSentTo(null)} />
          </Card>
        ) : (
          <Card style={{ gap: Space.md }}>
            <T kind="h2">Sign in</T>
            <T kind="sub">No password — we’ll email you a link. Your Pro plan and unlocked results follow your account on the web and the app.</T>
            <Field
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              onSubmitEditing={send}
            />
            <Button label="Email me a sign-in link" onPress={send} busy={busy} disabled={!email.trim() || loading} />
            {error && <Note tone="warn">{error}</Note>}
          </Card>
        )}

        <View style={{ gap: 4 }}>
          <T kind="label">About</T>
          <T kind="sub">Appraisals by Claude (Anthropic) with live web search. Estimates only — inspect before you buy.</T>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
