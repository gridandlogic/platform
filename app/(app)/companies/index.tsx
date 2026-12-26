import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Brand, Button, Card, Copy, Field, Heading, Screen, useColors } from '../../../components/ui';
import { CompanyTimeZone } from '../../../components/CompanyTimeZone';
import { resolveTimeZone } from '../../../lib/timezones';
import { useAccount } from '../../../lib/account';
import { type Company } from '../../../lib/companies';
import { errorMessage } from '../../../lib/auth';
import { supabase } from '../../../lib/supabase';

const pageSize = 20;

export default function CompanyDirectory() {
  const router = useRouter();
  const c = useColors();
  const { profile } = useAccount();
  const canCreate = profile?.role === 'super_admin' || profile?.role === 'admin';
  const [companies, setCompanies] = useState<Company[]>([]);
  const [count, setCount] = useState(0);
  const [index, setIndex] = useState(0);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [error, setError] = useState('');
  const [createError, setCreateError] = useState('');

  useFocusEffect(useCallback(() => {
    let live = true;
    setBusy(true);
    setError('');
    let request = supabase.from('clients').select('id,name,default_timezone,logo_url', { count: 'exact' });
    if (query) request = request.ilike('name', '%' + query.replace(/[\\%_]/g, '\\$&') + '%');
    void Promise.resolve(request.order('name').order('id').range(index * pageSize, (index + 1) * pageSize - 1))
      .then(({ data, count: total, error: failure }) => {
        if (!live) return;
        if (failure) throw failure;
        setCompanies(data ?? []);
        setCount(total ?? 0);
      }).catch((failure) => { if (live) setError(errorMessage(failure)); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [index, query, version]));

  async function create() {
    if (!name.trim()) { setCreateError('Enter a company name.'); return; }
    const zone = resolveTimeZone(timezone);
    if (!zone) { setCreateError('Choose a region and city for this company, such as Asia/Karachi.'); return; }
    setSaving(true);
    setCreateError('');
    try {
      const { data, error: failure } = await supabase.from('clients')
        .insert({ name: name.trim(), default_timezone: zone }).select('id').single();
      if (failure) throw failure;
      setName('');
      setCreating(false);
      setVersion((value) => value + 1);
      router.push({ pathname: '/companies/[id]', params: { id: data.id } });
    } catch (failure) { setCreateError(errorMessage(failure)); }
    finally { setSaving(false); }
  }
  function applySearch() {
    setIndex(0);
    setQuery(search.trim());
  }

  return <Screen workspace>
    <Brand />
    <View style={styles.heading}>
      <View style={{ flexShrink: 1, gap: 5 }}><Heading>Companies</Heading><Copy>{busy ? 'Loading companies…' : count + (count === 1 ? ' company' : ' companies')}</Copy></View>
      {canCreate && <Button label={creating ? 'Cancel' : 'New company'} secondary={creating} onPress={() => setCreating(!creating)} />}
    </View>
    {creating && canCreate && <Card>
      <Text style={[styles.name, { color: c.text }]}>Create a company</Text>
      <Field label="Company name" value={name} maxLength={120} onChangeText={setName} placeholder="Zaka Engineering" />
      <CompanyTimeZone value={timezone} onChange={setTimezone} />
      {!!createError && <Copy error>{createError}</Copy>}
      <Button label={saving ? 'Creating…' : 'Create company'} disabled={saving} onPress={() => void create()} />
    </Card>}
    <Card>
      <Field label="Search companies" placeholder="Search by name" value={search} onChangeText={setSearch} returnKeyType="search" onSubmitEditing={applySearch} />
      <Button label="Search" secondary onPress={applySearch} />
    </Card>
    {!!error && <Card><Copy error>{error}</Copy><Button label="Try again" secondary onPress={() => setVersion((value) => value + 1)} /></Card>}
    {!busy && !error && !companies.length && <Card><Copy>{query ? 'No companies match this search.' : 'No companies are visible to your account yet.'}</Copy></Card>}
    <View style={styles.grid}>
      {!busy && !error && companies.map((company) =>
        <Pressable key={company.id} accessibilityRole="link" accessibilityLabel={'Open ' + company.name}
          onPress={() => router.push({ pathname: '/companies/[id]', params: { id: company.id } })}
          style={({ pressed }) => [styles.tile, { backgroundColor: c.card, borderColor: pressed ? c.accentText : c.border }]}>
          <View style={{ gap: 6, flexShrink: 1 }}>
            <Text style={[styles.name, { color: c.text }]}>{company.name}</Text>
            <Copy>{company.default_timezone}</Copy>
          </View>
          <Text aria-hidden style={{ color: c.accentText, fontSize: 22 }}>↗</Text>
        </Pressable>)}
    </View>
    {count > pageSize && <View style={styles.heading}>
      <Button label="Previous" secondary disabled={busy || !index} onPress={() => setIndex(index - 1)} />
      <Copy>{index + 1} / {Math.ceil(count / pageSize)}</Copy>
      <Button label="Next" secondary disabled={busy || (index + 1) * pageSize >= count} onPress={() => setIndex(index + 1)} />
    </View>}
    <Button label="Dashboard" secondary onPress={() => router.replace('/dashboard')} />
  </Screen>;
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  tile: { flexGrow: 1, flexBasis: 235, minHeight: 94, borderWidth: 1, borderRadius: 14, padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  name: { fontSize: 18, fontWeight: '700' },
});
