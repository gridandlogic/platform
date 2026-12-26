import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { errorMessage } from '../lib/auth';
import { platformLabel, type SocialPage, type Assignment, type Manager } from '../lib/companies';
import { supabase } from '../lib/supabase';
import { Button, Card, Copy, Field, useColors } from './ui';

export function CompanyManagerAssignments({ companyId, pages, canRemove }: {
  companyId: string; pages: SocialPage[]; canRemove: boolean;
}) {
  const c = useColors();
  const [managers, setManagers] = useState<Manager[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [manager, setManager] = useState<Manager>();
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    void Promise.all([
      supabase.rpc('team_directory'),
      supabase.from('manager_assignments').select('user_id,social_account_id')
        .eq('client_id', companyId).not('social_account_id', 'is', null),
    ]).then(([team, assigned]) => {
      if (!live) return;
      if (team.error || assigned.error) throw team.error ?? assigned.error;
      setManagers(((team.data ?? []) as Manager[]).filter((person) => person.role === 'manager' && person.is_active));
      const rows = assigned.data ?? [];
      setAssignments(rows);
      setSelected(rows.filter((row) => row.user_id === manager?.id && row.social_account_id)
        .map((row) => row.social_account_id as string));
    }).catch((failure) => { if (live) setError(errorMessage(failure)); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [companyId, manager?.id, version]);

  async function save() {
    if (!manager || loading || saving) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const { error: failure } = await supabase.rpc('save_company_manager_pages', {
        target_user: manager.id, target_company: companyId, pages: selected,
      });
      if (failure) throw failure;
      setVersion((value) => value + 1);
      setNotice('Saved access for ' + (manager.full_name.trim() || manager.email || 'this manager') + '.');
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setSaving(false); }
  }

  const needle = search.toLowerCase().trim();
  const matches = managers.filter((person) => (person.full_name + ' ' + (person.email ?? '')).toLowerCase().includes(needle));
  const assignedIds = new Set(assignments.filter((row) => row.user_id === manager?.id).map((row) => row.social_account_id));

  return <Card>
    <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>Manager access</Text>
    <Copy>Choose an approved manager and select up to 10 pages in this company. A manager can work in up to 10 companies.</Copy>
    {!!error && <Copy error>{error}</Copy>}
    {!!notice && <Copy>{notice}</Copy>}
    {manager ? <>
      <View style={styles.row}>
        <View style={styles.person}><Text style={[styles.name, { color: c.text }]}>{manager.full_name || manager.email || 'Manager'}</Text><Copy>{manager.email}</Copy></View>
        <Button label="Change" secondary disabled={saving} onPress={() => { setManager(undefined); setNotice(''); }} />
      </View>
      {loading ? <Copy>Loading page assignments…</Copy>
        : !pages.length ? <Copy>Add a social page before assigning access.</Copy>
        : pages.map((page) => {
          const checked = selected.includes(page.id);
          const locked = !canRemove && assignedIds.has(page.id);
          return <Pressable key={page.id} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: locked || saving }}
            disabled={locked || saving} onPress={() => setSelected((current) =>
              current.includes(page.id) ? current.filter((id) => id !== page.id) : current.length < 10 ? [...current, page.id] : current
            )}
            style={[styles.option, { borderColor: checked ? c.accentText : c.border }]}>
            <View style={[styles.check, { borderColor: checked ? c.accentText : c.border }]}>
              <Text style={{ color: c.accentText }}>{checked ? '✓' : ' '}</Text>
            </View>
            <View style={styles.person}><Text style={[styles.name, { color: c.text }]}>{page.display_name}</Text><Copy>{platformLabel[page.platform]}</Copy></View>
          </Pressable>;
        })}
      <Button label={saving ? 'Saving…' : 'Save page access'} disabled={saving || loading || !pages.length} onPress={() => void save()} />
    </> : <>
      <Field label="Find a manager" value={search} onChangeText={setSearch} placeholder="Name or email" autoCapitalize="none" />
      {loading ? <Copy>Loading managers…</Copy> : !matches.length ? <Copy>No approved managers match this search.</Copy> : <>
        {matches.slice(0, 15).map((person) =>
          <Pressable key={person.id} accessibilityRole="button" onPress={() => { setLoading(true); setManager(person); setNotice(''); }}
            style={[styles.option, { borderColor: c.border }]}>
            <View style={styles.person}><Text style={[styles.name, { color: c.text }]}>{person.full_name || person.email || 'Manager'}</Text><Copy>{person.email}</Copy></View>
            <Text style={{ color: c.accentText }}>Select</Text>
          </Pressable>)}
        {matches.length > 15 && <Copy>Search by name or email to narrow the list.</Copy>}
      </>}
    </>}
  </Card>;
}

const styles = StyleSheet.create({
  title: { fontSize: 21, fontWeight: '700' },
  name: { fontSize: 15, fontWeight: '700' },
  person: { flex: 1, gap: 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 10, padding: 12 },
  check: { width: 25, height: 25, borderWidth: 1, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
});
