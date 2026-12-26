import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Brand, Button, Card, Copy, Heading, Screen, useColors } from '../../components/ui';
import { useAccount } from '../../lib/account';
import { supabase } from '../../lib/supabase';
import { roleLabel } from '../../lib/types';

export default function Dashboard() {
  const { profile, session, refresh } = useAccount();
  const c = useColors();
  const router = useRouter();
  const [summary, setSummary] = useState<{ clients: number; queued: number }>();
  const [error, setError] = useState('');
  useFocusEffect(useCallback(() => {
    let live = true;
    setError('');
    setSummary(undefined);
    void refresh();
    void Promise.all([
      supabase.from('clients').select('id', { count: 'exact', head: true }),
      supabase.from('posts').select('id', { count: 'exact', head: true }).eq('status', 'queued'),
    ]).then(([clients, queued]) => {
      if (!live) return;
      if (clients.error || queued.error) setError(clients.error?.message || queued.error?.message || '');
      else setSummary({ clients: clients.count ?? 0, queued: queued.count ?? 0 });
    });
    return () => { live = false; };
  }, [refresh]));

  return <Screen workspace>
    <Brand />
    <View style={{ gap: 6 }}>
      <Heading>Dashboard</Heading>
      <Copy>{profile?.full_name ? 'Welcome, ' + profile.full_name : 'Your social workspace'}</Copy>
    </View>
    <Card>
      <View style={styles.account}>
        <View style={styles.identity}>
          <Text style={[styles.label, { color: c.muted }]}>Signed in as</Text>
          <Text selectable style={[styles.accountEmail, { color: c.text }]}>{session?.user.email ?? 'Email unavailable'}</Text>
        </View>
        {profile && <Text style={[styles.badge, { color: c.accentText, borderColor: c.border }]}>{roleLabel[profile.role]}</Text>}
      </View>
      <View style={styles.actions}>
        {profile?.role === 'super_admin' && <Button label="Super admin" onPress={() => router.push('/superadmin')} />}
        <Button label="Companies" secondary onPress={() => router.push('/companies')} />
        <Button label="Settings" secondary onPress={() => router.push('/settings')} />
      </View>
    </Card>
    {error ? <Copy error>{error}</Copy> : <View style={styles.stats}>
      <View style={[styles.metric, { backgroundColor: c.card, borderColor: c.border }]}>
        <Text style={[styles.number, { color: c.text }]}>{summary?.clients ?? '—'}</Text><Copy>Client workspaces</Copy>
      </View>
      <View style={[styles.metric, { backgroundColor: c.card, borderColor: c.border }]}>
        <Text style={[styles.number, { color: c.text }]}>{summary?.queued ?? '—'}</Text><Copy>Queued posts</Copy>
      </View>
    </View>}
  </Screen>;
}

const styles = StyleSheet.create({
  account: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  identity: { flexShrink: 1, gap: 4 },
  label: { fontSize: 13 },
  accountEmail: { fontSize: 16, fontWeight: '700' },
  badge: { fontSize: 13, fontWeight: '700', borderWidth: 1, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metric: { flex: 1, minWidth: 140, borderWidth: 1, borderRadius: 16, padding: 18, gap: 4 },
  number: { fontSize: 32, fontWeight: '800', letterSpacing: -1 },
});
