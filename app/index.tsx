import { Redirect } from 'expo-router';
import { Loading } from '../components/ui';
import { useAccount } from '../lib/account';

export default function Index() {
  const { loading, session, profile } = useAccount();
  if (loading) return <Loading />;
  if (!session) return <Redirect href="/login" />;
  return <Redirect href={profile?.is_active ? '/dashboard' : '/waiting-for-access'} />;
}
