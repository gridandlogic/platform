import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import { Pressable, Text, View } from 'react-native';
import { errorMessage } from '../lib/auth';
import { platformLabel, type SocialPage } from '../lib/companies';
import { supabase } from '../lib/supabase';
import { Button, Card, Copy, Field, useColors } from './ui';

export function CompanyDraft({ companyId, pages, onSave }: {
  companyId: string; pages: SocialPage[]; onSave: () => void;
}) {
  const c = useColors();
  const [caption, setCaption] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [requestKey, setRequestKey] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (busy || !caption.trim() || !selected.length) return;
    const key = requestKey ?? Crypto.randomUUID();
    setRequestKey(key);
    setBusy(true);
    setError('');
    try {
      const { error } = await supabase.rpc('create_post_batch', { items: [{
        client_id: companyId, request_key: key, base_caption: caption.trim(), status: 'draft',
        media_type: 'text', media_urls: [],
        variants: selected.map((id) => ({ social_account_id: id, caption: caption.trim() })),
      }] });
      if (error) throw error;
      onSave();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <Card>
    <Text accessibilityRole="header" style={{ color: c.text, fontSize: 20, fontWeight: '700' }}>New draft</Text>
    <Field label="Caption" value={caption} onChangeText={(value) => { setCaption(value); setRequestKey(undefined); }}
      editable={!busy} multiline maxLength={10000} placeholder="Write your post caption" style={{ minHeight: 100, paddingTop: 12 }} />
    <Copy>Choose the pages that should see this draft.</Copy>
    {pages.map((page) => {
      const checked = selected.includes(page.id);
      const disabled = busy || (!checked && selected.length >= 20);
      return <Pressable key={page.id} accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
        disabled={disabled} onPress={() => {
          setSelected((current) => checked ? current.filter((id) => id !== page.id) : [...current, page.id]);
          setRequestKey(undefined);
        }} style={{ borderWidth: 1, borderColor: checked ? c.accentText : c.border, borderRadius: 10, padding: 12, gap: 4 }}>
        <Text style={{ color: checked ? c.accentText : c.text, fontWeight: '700' }}>{checked ? '✓ ' : ''}{page.display_name}</Text>
        <Copy>{platformLabel[page.platform]}</Copy>
      </Pressable>;
    })}
    {!!error && <Copy error>{error}</Copy>}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Button label={busy ? 'Saving…' : 'Save draft'} disabled={busy || !caption.trim() || !selected.length} onPress={() => void save()} />
    </View>
  </Card>;
}
