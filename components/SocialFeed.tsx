import { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { formatCompanyTime } from '../lib/timezones';
import { errorMessage } from '../lib/auth';
import { platformLabel, type SocialPage } from '../lib/companies';
import { social, type LivePost } from '../lib/liveSocial';
import { Button, Card, Copy, useColors } from './ui';

export function SocialFeed({ page, timeZone }: { page: SocialPage; timeZone: string }) {
  const c = useColors();
  const [rows, setRows] = useState<LivePost[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string>();
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setBusy(true); setError('');
    void social<{ posts: LivePost[]; next: string | null }>('feed', { accountId: page.id, cursor }).then((result) => {
      if (!live) return;
      setRows((current) => cursor ? [...current, ...result.posts.filter((post) => !current.some((old) => old.id === post.id))] : result.posts);
      setNext(result.next && result.next !== cursor ? result.next : null);
    }).catch((failure) => { if (live) setError(errorMessage(failure)); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [page.id, cursor, reload]);

  return <Card>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
      <Text accessibilityRole="header" style={{ color: c.text, fontSize: 20, fontWeight: '700' }}>{platformLabel[page.platform]} posts</Text>
      <Button label="Refresh" secondary disabled={busy} onPress={() => { setCursor(undefined); setRows([]); setNext(null); setReload((n) => n + 1); }} />
    </View>
    {busy && !rows.length && <Copy>Loading live posts…</Copy>}
    {!!error && <Copy error>{error}</Copy>}
    {!busy && !error && !rows.length && <Copy>No posts were returned for this account.</Copy>}
    {rows.map((row) => <View key={row.id} style={{ gap: 8, paddingTop: 12, borderTopWidth: 1, borderColor: c.border }}>
      {row.publishedAt && <Copy>{formatCompanyTime(row.publishedAt, timeZone)}</Copy>}
      <Text selectable style={{ color: c.text, lineHeight: 22 }}>{row.text || 'Post without a caption'}</Text>
      {row.url && <Button label={'View on ' + platformLabel[page.platform]} secondary onPress={() => {
        void Linking.openURL(row.url!).catch(() => setError('Could not open this post.'));
      }} />}
    </View>)}
    {next && <Button label={busy ? 'Loading…' : 'Load more posts'} secondary disabled={busy}
      onPress={() => { if (error && cursor) setReload((n) => n + 1); else setCursor(next); }} />}
  </Card>;
}
