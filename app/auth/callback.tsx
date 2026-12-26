import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Button, Copy, Heading, Loading, Screen } from '../../components/ui';
import { errorMessage, exchangeCode } from '../../lib/auth';

export default function Callback() {
  const router = useRouter();
  const { code, error_description: providerError } = useLocalSearchParams<{ code?: string; error_description?: string }>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!code) {
      setError(providerError || 'This sign-in link is missing its code.');
      return;
    }
    let active = true;
    void exchangeCode(code).then(() => {
      if (active) router.replace('/dashboard');
    }).catch((failure) => {
      if (active) setError(errorMessage(failure));
    });
    return () => { active = false; };
  }, [code, providerError, router]);
  if (!error) return <Loading />;
  return <Screen><Heading>Could not finish sign-in</Heading><Copy error>{error}</Copy>
    <Button label="Return to sign in" onPress={() => router.replace('/login')} /></Screen>;
}
