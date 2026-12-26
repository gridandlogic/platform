import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Brand, Button, Card, Copy, Field, Heading, Screen, useColors } from '../../../components/ui';
import { useAccount } from '../../../lib/account';
import { errorMessage } from '../../../lib/auth';
import { supabase } from '../../../lib/supabase';
import { roleLabel, type Role } from '../../../lib/types';

type TeamMember = { id: string; full_name: string; email: string | null; role: Role; is_active: boolean };

function MemberRow({ member, own, action }: { member: TeamMember; own?: boolean; action?: React.ReactNode }) {
  const c = useColors();
  return <View style={[styles.row, { borderTopColor: c.border }]}>
    <View style={styles.member}>
      <Text style={[styles.name, { color: c.text }]}>{member.full_name.trim() || 'Name not provided'}</Text>
      <Copy>{member.email ?? 'Email unavailable'}</Copy>
      {own && <Copy>Your account</Copy>}
    </View>
    {action ?? <Text style={[styles.badge, { color: member.role === 'super_admin' ? c.accentText : c.muted, borderColor: c.border }]}>
      {roleLabel[member.role]}{!member.is_active ? ' · Inactive' : ''}
    </Text>}
  </View>;
}

export default function SuperAdmin() {
  const { profile, session } = useAccount();
  const c = useColors();
  const router = useRouter();
  const isSuperAdmin = profile?.role === 'super_admin';
  const myId = session?.user.id;
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [query, setQuery] = useState('');
  const [load, setLoad] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [approveError, setApproveError] = useState('');
  const [notice, setNotice] = useState('');
  const [approving, setApproving] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    if (!isSuperAdmin) return;
    let live = true;
    setLoading(true);
    setLoadError('');
    void Promise.resolve(supabase.rpc('team_directory')).then(({ data, error }) => {
      if (!live) return;
      if (error) {
        setMembers([]);
        setLoadError(error.message);
      } else setMembers(((data ?? []) as TeamMember[]).sort((a, b) =>
        Number(b.id === myId) - Number(a.id === myId)
        || Number(b.role === 'super_admin') - Number(a.role === 'super_admin')
        || (a.email ?? '').localeCompare(b.email ?? ''),
      ));
    }).catch((failure) => {
      if (live) setLoadError(errorMessage(failure));
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [isSuperAdmin, load, myId]));

  async function approve(member: TeamMember) {
    if (approving || loading || member.is_active || member.role === 'super_admin' || member.role === 'client' || member.id === myId) return;
    setApproving(member.id);
    setApproveError('');
    setNotice('');
    try {
      const { error } = await supabase.rpc('set_team_member', {
        target: member.id, new_role: member.role, active: true,
      });
      if (error) throw error;
      setMembers((current) => current.map((row) => row.id === member.id ? { ...row, is_active: true } : row));
      setNotice('Approved ' + (member.email || member.full_name.trim() || 'account') + '.');
    } catch (failure) { setApproveError(errorMessage(failure)); }
    finally { setApproving(null); }
  }

  if (!isSuperAdmin) return <Redirect href="/dashboard" />;
  const needle = query.toLowerCase().trim();
  const visible = members.filter((member) => [member.email, member.full_name, roleLabel[member.role]]
    .some((value) => value?.toLowerCase().includes(needle)));
  const waiting = visible.filter((member) => !member.is_active && (member.role === 'manager' || member.role === 'admin'));
  const team = visible.filter((member) => member.is_active || member.role === 'super_admin' || member.role === 'client');

  return <Screen workspace>
    <Brand />
    <Heading>Super admin</Heading>
    <Button label="Manage companies" secondary onPress={() => router.push('/companies')} />
    <Field label="Search accounts" placeholder="Email, name, or role" autoCapitalize="none" value={query} onChangeText={setQuery} />
    <Button label="Refresh accounts" secondary disabled={loading || !!approving} onPress={() => setLoad((value) => value + 1)} />
    <Card>
      <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>Waiting for access</Text>
      {!!notice && <Copy>{notice}</Copy>}
      {!!approveError && <Copy error>{approveError}</Copy>}
      {loadError ? <Copy error>{loadError}</Copy> : loading ? <Copy>Loading account requests…</Copy>
        : !waiting.length ? <Copy>{needle ? 'No matching accounts waiting for access.' : 'No accounts waiting for access.'}</Copy>
        : waiting.map((member) => <MemberRow key={member.id} member={member} action={
          <Button label={approving === member.id ? 'Approving…' : 'Approve as ' + roleLabel[member.role].toLowerCase()}
            disabled={!!approving || loading} onPress={() => void approve(member)} />
        } />)}
    </Card>
    <Card>
      <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>Team &amp; roles</Text>
      {loading ? <Copy>Loading team accounts…</Copy> : team.length
        ? team.map((member) => <MemberRow key={member.id} member={member} own={member.id === myId} />)
        : !loadError && <Copy>{needle ? 'No matching team accounts.' : 'No team accounts found.'}</Copy>}
    </Card>
    <Button label="Back to dashboard" secondary onPress={() => router.replace('/dashboard')} />
  </Screen>;
}

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '700' },
  row: { borderTopWidth: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingTop: 12 },
  member: { flexShrink: 1, gap: 3 },
  name: { fontSize: 15, fontWeight: '700' },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, fontSize: 12, fontWeight: '700' },
});
