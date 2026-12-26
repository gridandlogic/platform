import { Redirect, Slot } from 'expo-router';
import { Loading } from '../../components/ui';
import { useAccount } from '../../lib/account';

export default function AuthLayout() {
  const { loading, session, profile } = useAccount();
  if (loading) return <Loading />;
  return session ? <Redirect href={profile?.is_active ? '/dashboard' : '/waiting-for-access'} /> : <Slot />;
}
