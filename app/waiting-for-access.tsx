import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Brand, Button, Card, Copy, Heading, Loading, Screen } from '../components/ui';
import { useAccount } from '../lib/account';
import { errorMessage } from '../lib/auth';
import { supabase } from '../lib/supabase';

export default function WaitingForAccess() {
  const { session, profile, loading, refreshing, refresh, error } = useAccount();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  if (loading) return <Loading />;
  if (!session) return <Redirect href="/login" />;
  if (profile?.is_active) return <Redirect href="/dashboard" />;

  async function signOut() {
    setLogoutError('');
    setSigningOut(true);
    try {
      const { error: failure } = await supabase.auth.signOut();
      if (failure) throw failure;
    } catch (failure) { setLogoutError(errorMessage(failure)); }
    finally { setSigningOut(false); }
  }

  return <Screen>
    <Brand />
    <Heading>{profile ? 'Waiting for access' : 'Could not check your access'}</Heading>
    <Card>
      <Copy>{profile ? 'A super admin needs to approve your account before you can open the workspace.' : error || 'Try checking your access again.'}</Copy>
      {(profile?.full_name || session.user.email) && <Copy>
        {[profile?.full_name, session.user.email].filter(Boolean).join(' · ')}
      </Copy>}
      {!!logoutError && <Copy error>{logoutError}</Copy>}
      <Button label={refreshing ? 'Checking approval…' : 'Check approval status'} disabled={refreshing || signingOut} onPress={() => void refresh()} />
      <Button label="Sign out" secondary disabled={signingOut} onPress={() => void signOut()} />
    </Card>
  </Screen>;
}
