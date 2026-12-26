import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Button, Card, Copy, Field, Heading, Loading, Screen } from '../../components/ui';
import { errorMessage, exchangeCode } from '../../lib/auth';
import { supabase } from '../../lib/supabase';

export default function ResetPassword() {
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!code) { setError('Request a new reset link from the sign-in page.'); return; }
    let active = true;
    void exchangeCode(code).then(() => { if (active) setReady(true); })
      .catch((failure) => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [code]);

  async function save() {
    setError('');
    if (password.length < 8) { setError('Use at least eight characters.'); return; }
    setBusy(true);
    try {
      const { error: failure } = await supabase.auth.updateUser({ password });
      if (failure) throw failure;
      router.replace('/dashboard');
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  if (!ready && !error) return <Loading />;
  return <Screen><Heading>Set a new password</Heading><Card>
    {!!error && <Copy error>{error}</Copy>}
    {ready ? <>
      <Field label="New password" secureTextEntry autoComplete="new-password" value={password} onChangeText={setPassword} />
      <Button label="Save password" disabled={busy} onPress={() => void save()} />
    </> : <Button label="Request another link" onPress={() => router.replace('/forgot-password')} />}
  </Card></Screen>;
}
