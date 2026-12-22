import { NativeTabs } from 'expo-router/native-tabs';

import { C } from '@/constants/theme';

/* Scan, Deals, Account. A Ledger tab arrives with the Books phase. */
export default function TabsLayout() {
  return (
    <NativeTabs backgroundColor={C.bg} indicatorColor={C.surface2} labelStyle={{ selected: { color: C.ink } }} tintColor={C.accentText}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Scan</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="viewfinder" md="document_scanner" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="deals">
        <NativeTabs.Trigger.Label>Deals</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="square.stack.3d.up" md="view_kanban" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="account">
        <NativeTabs.Trigger.Label>Account</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.crop.circle" md="person" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
