import { Redirect, Slot } from 'expo-router';
import { Loading } from '../../components/ui';
import { useAccount } from '../../lib/account';

export default function SignedInLayout() {
  const { loading, profile, session } = useAccount();
  if (loading) return <Loading />;
  if (!session) return <Redirect href="/login" />;
  if (!profile?.is_active) return <Redirect href="/waiting-for-access" />;
  return <Slot />;
}
