import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { errorMessage } from '../lib/auth';
import { listCompanyPosts, platformLabel, type CompanyPost, type SocialPage } from '../lib/companies';
import { formatCompanyTime } from '../lib/timezones';
import { supabase } from '../lib/supabase';
import { Button, Card, Copy, Field, useColors } from './ui';

const pageSize = 15;

export function CompanyPosts({ companyId, pages, canEdit, timeZone }: { companyId: string; pages: SocialPage[]; canEdit: boolean; timeZone: string }) {
  const c = useColors();
  const [posts, setPosts] = useState<CompanyPost[]>([]);
  const [count, setCount] = useState(0);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<CompanyPost>();
  const [base, setBase] = useState('');
  const [scheduled, setScheduled] = useState('');
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    void listCompanyPosts(companyId, index, pageSize).then(({ rows, count: total }) => {
      if (live) { setPosts(rows); setCount(total); }
    }).catch((failure) => { if (live) setError(errorMessage(failure)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [companyId, index, version]);

  function start(post: CompanyPost) {
    setEditing(post);
    setBase(post.base_caption);
    setScheduled(post.scheduled_at ? new Date(post.scheduled_at).toISOString() : '');
    setCaptions(Object.fromEntries(post.variants.map((variant) => [variant.id, variant.caption])));
    setEditError('');
    setNotice('');
  }
  async function save() {
    if (!editing) return;
    const timestamp = scheduled.trim();
    if ((editing.status === 'queued' || timestamp) && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(timestamp) || Number.isNaN(Date.parse(timestamp)))) {
      setEditError('Enter a date and time with a zone, for example 2027-01-15T15:00:00Z.');
      return;
    }
    setSaving(true); setEditError('');
    try {
      const { error: failure } = await supabase.rpc('edit_unpublished_company_post', {
        target_post: editing.id, base, scheduled: timestamp ? new Date(timestamp).toISOString() : null, captions,
      });
      if (failure) throw failure;
      setEditing(undefined);
      setVersion((value) => value + 1);
      setNotice('Post changes saved.');
    } catch (failure) { setEditError(errorMessage(failure)); }
    finally { setSaving(false); }
  }
  function label(id: string) {
    const page = pages.find((item) => item.id === id);
    return page ? platformLabel[page.platform] + ' · ' + page.display_name : 'Social page';
  }

  return <>
    {!!notice && <Copy>{notice}</Copy>}
    {error ? <Card><Copy error>{error}</Copy><Button label="Reload posts" secondary onPress={() => setVersion((value) => value + 1)} /></Card>
      : loading ? <Card><Copy>Loading company posts…</Copy></Card>
      : !posts.length ? <Card><Copy>No workspace posts to show yet.</Copy></Card>
      : posts.map((post) => <Card key={post.id}>
        <Text accessibilityRole="header" style={{ color: c.text, fontSize: 19, fontWeight: '700', textTransform: 'capitalize' }}>{post.status}</Text>
        {post.scheduled_at && <Copy>{formatCompanyTime(post.scheduled_at, timeZone)}</Copy>}
        {editing?.id === post.id ? <>
          <Field label="Base caption" value={base} onChangeText={setBase} multiline maxLength={10000} />
          <Field label="Scheduled time (ISO 8601)" value={scheduled} onChangeText={setScheduled} autoCapitalize="none" />
          {post.variants.map((variant) => <Field key={variant.id} label={label(variant.social_account_id) + ' caption'} value={captions[variant.id] ?? ''}
            onChangeText={(caption) => setCaptions((current) => ({ ...current, [variant.id]: caption }))} multiline maxLength={10000} />)}
          {!!editError && <Copy error>{editError}</Copy>}
          <Button label={saving ? 'Saving…' : 'Save changes'} disabled={saving} onPress={() => void save()} />
          <Button label="Cancel" secondary disabled={saving} onPress={() => setEditing(undefined)} />
        </> : <>
          {canEdit && !!post.base_caption && <Copy>{post.base_caption}</Copy>}
          {post.variants.map((variant) => <View key={variant.id} style={{ borderTopWidth: 1, borderColor: c.border, paddingTop: 10, gap: 4 }}>
            <Text style={{ color: c.text, fontWeight: '700' }}>{label(variant.social_account_id)}</Text>
            <Copy>{variant.caption || 'No caption'}</Copy>
            <Copy>{variant.status}</Copy>
          </View>)}
          {canEdit && ['draft', 'queued'].includes(post.status) && post.variants.every((item) => item.attempt_count === 0) &&
            <Button label="Edit post" secondary disabled={saving} onPress={() => start(post)} />}
        </>}
      </Card>)}
    {count > pageSize && <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
      <Button label="Previous" secondary disabled={loading || saving || !index} onPress={() => { setEditing(undefined); setIndex(index - 1); }} />
      <Copy>{index + 1} / {Math.ceil(count / pageSize)}</Copy>
      <Button label="Next" secondary disabled={loading || saving || (index + 1) * pageSize >= count} onPress={() => { setEditing(undefined); setIndex(index + 1); }} />
    </View>}
  </>;
}
