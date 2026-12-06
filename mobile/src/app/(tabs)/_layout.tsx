import { NativeTabs } from 'expo-router/native-tabs';

import { C } from '@/constants/theme';

/* Scan + Account for now; Deals and Ledger tabs arrive with later steps. */
export default function TabsLayout() {
  return (
    <NativeTabs backgroundColor={C.bg} indicatorColor={C.surface2} labelStyle={{ selected: { color: C.ink } }} tintColor={C.accentText}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Scan</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="viewfinder" md="document_scanner" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="account">
        <NativeTabs.Trigger.Label>Account</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.crop.circle" md="person" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
