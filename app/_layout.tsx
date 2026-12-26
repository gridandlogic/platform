import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AccountProvider, useAccount } from '../lib/account';
import { useColors } from '../components/ui';

function Routes() {
  const { theme } = useAccount();
  const colors = useColors();
  return <>
    <StatusBar style={theme === 'white' ? 'dark' : 'light'} />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />
  </>;
}
export default function Layout() {
  return <AccountProvider><Routes /></AccountProvider>;
}
