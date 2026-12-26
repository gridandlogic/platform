import { FunctionsHttpError } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { errorMessage } from '../lib/auth';
import { platformLabel, platforms, type PlatformId } from '../lib/companies';
import { supabase } from '../lib/supabase';
import { Button, Card, Copy, Field, useColors } from './ui';

type Request = { email: string; platform: PlatformId; connected_at: string | null };
type Invite = { email: string; expires_at: string; accepted_at: string | null; emailed_at: string | null };
const pageSize = 15;

export function CompanyClientInvites({ companyId, ownEmail, onConnectOwn }: {
  companyId: string; ownEmail?: string; onConnectOwn: () => void;
}) {
  const c = useColors();
  const [email, setEmail] = useState('');
  const [selected, setSelected] = useState<PlatformId[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [index, setIndex] = useState(0);
  const [total, setTotal] = useState(0);
  const [version, setVersion] = useState(0);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  const isOwnEmail = !!ownEmail && email.trim().toLowerCase() === ownEmail.trim().toLowerCase();

  useEffect(() => {
    let live = true;
    setLoading(true);
    setListError('');
    async function load() {
      const list = await supabase.from('company_client_invites').select('email,expires_at,accepted_at,emailed_at', { count: 'exact' })
        .eq('client_id', companyId).order('invited_at', { ascending: false }).order('email')
        .range(index * pageSize, (index + 1) * pageSize - 1);
      if (list.error) throw list.error;
      const emails = list.data.map((item) => item.email);
      const choices = emails.length ? await supabase.from('company_platform_requests').select('email,platform,connected_at')
        .eq('company_id', companyId).in('email', emails) : { data: [], error: null };
      if (choices.error) throw choices.error;
      if (!live) return;
      setInvites(list.data);
      setRequests((choices.data ?? []) as Request[]);
      setTotal(list.count ?? 0);
    }
    void load().catch((failure) => {
      if (!live) return;
      const error = errorMessage(failure);
      setListError(/emailed_at|company_platform_requests|schema cache/i.test(error)
        ? 'Apply the client platform requests migration in Supabase to load invitations.' : error);
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [companyId, index, version]);

  async function send(address: string, requested: PlatformId[]) {
    if (sending) return;
    address = address.trim();
    if (ownEmail && address.toLowerCase() === ownEmail.trim().toLowerCase()) {
      onConnectOwn();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setMessage({ text: 'Enter a valid client email address.', error: true });
      return;
    }
    setSending(true);
    setMessage(undefined);
    try {
      const { data, error } = await supabase.functions.invoke('invite-company-client', {
        body: { companyId, email: address, platforms: requested },
      });
      if (error instanceof FunctionsHttpError) {
        const response = await error.context.json().catch(() => null);
        throw new Error(typeof response?.message === 'string' ? response.message :
          error.context.status === 404 ? 'Deploy the invite-company-client function in Supabase before sending requests.' : error.message);
      }
      if (error || !data?.sent) throw error ?? new Error('Could not send the invitation.');
      setEmail('');
      setSelected([]);
      setMessage({ text: 'Email sent to ' + address + (requested.length ? ' for ' + requested.length + ' platform' + (requested.length === 1 ? '.' : 's.') : '.'), error: false });
    } catch (failure) { setMessage({ text: errorMessage(failure), error: true }); }
    finally { setIndex(0); setVersion((value) => value + 1); setSending(false); }
  }

  return <>
    <Card>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>Request client access</Text>
        <Button label="Connect my accounts" secondary disabled={sending} onPress={onConnectOwn} />
      </View>
      <Copy>Send one invitation to view this company’s workspace and connect any platforms you select.</Copy>
      <Field label="Client email" placeholder="name@company.com" autoComplete="email" keyboardType="email-address"
        autoCapitalize="none" autoCorrect={false} maxLength={254} value={email} onChangeText={setEmail} />
      {isOwnEmail ? <>
        <Copy>You already have access to this company. Open Connections to authorize the social accounts you manage.</Copy>
        <Button label="Go to my connections" onPress={onConnectOwn} />
      </> : <>
      <View style={styles.row}>
        <Text style={[styles.label, { color: c.text }]}>Platforms to connect</Text>
        <Button label={selected.length === platforms.length ? 'Clear all' : 'Select all six'} secondary disabled={sending}
          onPress={() => setSelected(selected.length === platforms.length ? [] : [...platforms])} />
      </View>
      <View style={styles.choices}>
        {platforms.map((platform) => {
          const checked = selected.includes(platform);
          return <Pressable key={platform} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: sending }}
            disabled={sending} style={[styles.choice, { borderColor: checked ? c.accentText : c.border, backgroundColor: c.bg }]}
            onPress={() => setSelected((current) => checked ? current.filter((item) => item !== platform) : [...current, platform])}>
            <Text style={{ color: checked ? c.accentText : c.text, fontWeight: '700' }}>{checked ? '✓   ' : ''}{platformLabel[platform]}</Text>
          </Pressable>;
        })}
      </View>
      <Copy>{selected.length ? 'The client authorizes each selected platform in its own sign-in window.' : 'This invitation grants workspace viewing access.'}</Copy>
      <Button label={sending ? 'Sending…' : selected.length ? 'Send one platform request' : 'Send workspace invitation'}
        disabled={sending} onPress={() => void send(email, selected)} />
      {!!message && <Copy error={message.error}>{message.text}</Copy>}
      </>}
    </Card>
    <Card>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>Client requests</Text>
        <Button label="Refresh" secondary disabled={loading || sending} onPress={() => setVersion((value) => value + 1)} />
      </View>
      {listError ? <Copy error>{listError}</Copy> : loading ? <Copy>Loading invitations…</Copy>
        : !invites.length ? <Copy>No clients have been invited.</Copy>
        : invites.map((invite) => {
          const assigned = requests.filter((request) => request.email === invite.email);
          const pending = assigned.filter((request) => !request.connected_at);
          const expired = Date.parse(invite.expires_at) < Date.now();
          const state = invite.accepted_at ? 'Workspace access active' : expired ? 'Invitation expired' :
            invite.emailed_at ? 'Email sent · Awaiting sign-in' : 'Email delivery unconfirmed';
          return <View key={invite.email} style={[styles.invite, { borderColor: c.border }]}>
            <View style={styles.row}>
              <View style={{ flexShrink: 1, gap: 4 }}>
                <Text style={{ color: c.text, fontWeight: '700' }}>{invite.email}</Text>
                <Copy>{state}</Copy>
              </View>
              {(!invite.accepted_at || pending.length > 0) && <Button label="Resend email" secondary disabled={sending}
                onPress={() => void send(invite.email, pending.map((item) => item.platform))} />}
            </View>
            <View style={styles.choices}>
              {assigned.map((item) => <Text key={item.platform} style={[styles.status, { color: item.connected_at ? c.accentText : c.muted, borderColor: c.border }]}>
                {platformLabel[item.platform]} · {item.connected_at ? 'Authorized' : 'Pending'}
              </Text>)}
            </View>
          </View>;
        })}
      {total > pageSize && <View style={styles.row}>
        <Button label="Previous" secondary disabled={loading || index === 0} onPress={() => setIndex(index - 1)} />
        <Copy>{index + 1} / {Math.ceil(total / pageSize)}</Copy>
        <Button label="Next" secondary disabled={loading || (index + 1) * pageSize >= total} onPress={() => setIndex(index + 1)} />
      </View>}
    </Card>
  </>;
}
const styles = StyleSheet.create({
  title: { fontSize: 21, fontWeight: '800' },
  label: { fontWeight: '700', fontSize: 15 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  invite: { borderTopWidth: 1, paddingTop: 14, gap: 9 },
  status: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, fontSize: 12, fontWeight: '700' },
});
