import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { C } from '@/constants/theme';
import { AuthProvider } from '@/lib/auth';
import { ShareProvider } from '@/lib/share';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, text: C.ink, border: C.line, primary: C.accentText },
};

/* The share provider sits on top, as expo-share-intent asks, so a listing
   shared from another app is available before any screen mounts. */
export default function RootLayout() {
  return (
    <ShareProvider>
      <AuthProvider>
        <ThemeProvider value={theme}>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerStyle: { backgroundColor: C.bg }, headerTintColor: C.ink, contentStyle: { backgroundColor: C.bg } }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="appraisal/[id]" options={{ title: 'Appraisal', headerBackTitle: 'Scan' }} />
            <Stack.Screen name="auth" options={{ title: 'Signing in', presentation: 'modal' }} />
          </Stack>
        </ThemeProvider>
      </AuthProvider>
    </ShareProvider>
  );
}
