import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { Brand, Button, Card, Copy, Field, Heading, Screen } from '../../components/ui';
import { useAccount } from '../../lib/account';
import { errorMessage } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { roleLabel } from '../../lib/types';

const formats = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

export default function Settings() {
  const { profile, session, theme, update } = useAccount();
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => { setName(profile?.full_name ?? ''); }, [profile?.full_name]);

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await work(); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  async function uploadAvatar() {
    if (!profile) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
    if (result.canceled) return;
    const asset = result.assets[0];
    const response = await fetch(asset.uri);
    if (!response.ok) throw new Error('Could not read the selected image.');
    const mime = asset.mimeType || response.headers.get('content-type') || '';
    if (!(mime in formats)) throw new Error('Choose a JPG, PNG, or WebP image.');
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 5 * 1024 * 1024) throw new Error('Choose an image smaller than 5 MB.');
    const path = profile.id + '/' + Crypto.randomUUID() + '.' + formats[mime as keyof typeof formats];
    const bucket = supabase.storage.from('avatars');
    const { error: failure } = await bucket.upload(path, bytes, { contentType: mime });
    if (failure) throw failure;
    try { await update({ avatar_url: bucket.getPublicUrl(path).data.publicUrl }); }
    catch (failure) { await bucket.remove([path]); throw failure; }
    setNotice('Profile picture saved.');
  }

  return <Screen workspace><Brand /><Heading>Settings</Heading>
    <Card>
      <Copy>{session?.user.email}</Copy>
      <Copy>{profile ? roleLabel[profile.role] : ''}</Copy>
      {profile?.avatar_url && <Image source={{ uri: profile.avatar_url }} accessibilityLabel="Profile picture" style={{ width: 72, height: 72, borderRadius: 36 }} />}
      <Button label="Change profile picture" secondary disabled={busy} onPress={() => void run(uploadAvatar)} />
      <Field label="Full name" value={name} maxLength={120} onChangeText={setName} />
      <Button label="Save name" disabled={busy} onPress={() => void run(async () => {
        await update({ full_name: name.trim() }); setNotice('Name saved.');
      })} />
      <Button label={theme === 'black' ? 'Switch to White theme' : 'Switch to Black theme'} secondary disabled={busy} onPress={() => void run(async () => {
        await update({ theme: theme === 'black' ? 'white' : 'black' }); setNotice('Theme saved.');
      })} />
      {!!error && <Copy error>{error}</Copy>}
      {!!notice && <Copy>{notice}</Copy>}
    </Card>
    <Button label="Back to dashboard" secondary onPress={() => router.replace('/dashboard')} />
    <Button label="Sign out" secondary disabled={busy} onPress={() => void run(async () => {
      const { error: failure } = await supabase.auth.signOut();
      if (failure) throw failure;
    })} />
  </Screen>;
}
