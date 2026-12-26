import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { CompanyManagerAssignments } from '../../../components/CompanyManagerAssignments';
import { CompanyClientInvites } from '../../../components/CompanyClientInvites';
import { CompanyDraft } from '../../../components/CompanyDraft';
import { SocialConnect } from '../../../components/SocialConnect';
import { SocialFeed } from '../../../components/SocialFeed';
import { SocialPublish } from '../../../components/SocialPublish';
import { CompanyPosts } from '../../../components/CompanyPosts';
import { Brand, Button, Card, Copy, Field, Heading, Screen, useColors } from '../../../components/ui';
import { useAccount } from '../../../lib/account';
import { errorMessage } from '../../../lib/auth';
import { normalizePageUrl, pageConnectionStatus, platformLabel, platforms, type Company, type PlatformId, type SocialPage } from '../../../lib/companies';
import { supabase } from '../../../lib/supabase';

type Section = 'Pages' | 'Connections' | 'Posts' | 'Live feed' | 'Publish' | 'People' | 'Clients';
const accents: Record<PlatformId, string> = { facebook: '#69A9FF', instagram: '#FF95BF', linkedin: '#63C8FF', threads: '#EDF4F8', tiktok: '#5CE3D6', youtube: '#FF6468' };

export default function CompanyWorkspace() {
  const { id, social_attempt: returnedAttempt } = useLocalSearchParams<{ id: string; social_attempt?: string }>();
  const router = useRouter();
  const c = useColors();
  const { profile, session } = useAccount();
  const canPublish = profile?.role === 'super_admin' || profile?.role === 'manager';
  const superAdmin = profile?.role === 'super_admin';
  const managePeople = superAdmin || profile?.role === 'admin';
  const isClient = profile?.role === 'client';
  const [company, setCompany] = useState<Company>();
  const [pages, setPages] = useState<SocialPage[]>([]);
  const [section, setSection] = useState<Section>(returnedAttempt ? 'Connections' : 'Pages');
  const [pendingPlatforms, setPendingPlatforms] = useState<PlatformId[]>([]);
  const [requestError, setRequestError] = useState('');
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const [pagesSetupPending, setPagesSetupPending] = useState(false);
  const [liveAccount, setLiveAccount] = useState<string>();
  const [adding, setAdding] = useState<PlatformId>();
  const [creatingPost, setCreatingPost] = useState(false);
  const [postVersion, setPostVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [pageError, setPageError] = useState('');

  useFocusEffect(useCallback(() => {
    let live = true;
    setLoading(true); setError('');
    void Promise.all([
      supabase.from('clients').select('id,name,default_timezone,logo_url').eq('id', id).maybeSingle(),
      supabase.from('social_accounts').select('id,platform,display_name,profile_url,disconnected_at,token_expires_at,external_account_id')
        .eq('client_id', id).order('display_name').order('id').limit(100),
    ]).then(([work, accounts]) => {
      if (!live) return;
      if (work.error) throw work.error;
      if (!work.data) throw new Error('Company unavailable. Check that you signed in with the account assigned to this company.');
      setCompany(work.data);
      if (accounts.error?.code === '42703' && accounts.error.message.includes('profile_url')) {
        setPages([]);
        setPagesSetupPending(true);
        return;
      }
      if (accounts.error) throw accounts.error;
      setPagesSetupPending(false);
      setPages((accounts.data ?? []) as SocialPage[]);
    }).catch((failure) => { if (live) { setCompany(undefined); setError(errorMessage(failure)); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [id, version]));

  useEffect(() => {
    if (!isClient || !id) return;
    let alive = true;
    setRequestError('');
    void Promise.resolve(supabase.from('company_platform_requests').select('platform')
      .eq('company_id', id).is('connected_at', null)).then(({ data, error: failure }) => {
      if (!alive) return;
      if (failure) throw failure;
      setPendingPlatforms([...new Set((data ?? []).map((row) => row.platform as PlatformId))]);
    }).catch((failure) => { if (alive) setRequestError(errorMessage(failure)); });
    return () => { alive = false; };
  }, [id, isClient, version]);

  useEffect(() => {
    if (returnedAttempt && (managePeople || isClient)) setSection('Connections');
  }, [returnedAttempt, managePeople, isClient]);

  function start(platform: PlatformId) {
    setAdding(platform); setName(''); setUrl(''); setPageError('');
  }
  async function add() {
    if (!adding || !name.trim()) { setPageError('Enter the page name and link.'); return; }
    setSaving(true); setPageError('');
    try {
      const profileUrl = normalizePageUrl(url, adding);
      const { error: failure } = await supabase.rpc('register_company_page', {
        target_company: id, network: adding, page_name: name.trim(), url: profileUrl,
      });
      if (failure) throw failure;
      setAdding(undefined);
      setVersion((value) => value + 1);
    } catch (failure) {
      setPageError(failure instanceof TypeError ? 'Enter the full page link starting with https://.' : errorMessage(failure));
    } finally { setSaving(false); }
  }

  const livePages = pages.filter((page) => !page.disconnected_at);
  const connectedCount = pages.filter((page) => pageConnectionStatus(page) === 'Connected').length;
  const selectedLive = livePages.find((page) => page.id === liveAccount) ?? livePages[0];

  return <Screen workspace>
    <Brand />
    <Button label="All companies" secondary onPress={() => router.replace('/companies')} />
    {loading && !company ? <Copy>Loading company…</Copy> : error
      ? <Card><Copy error>{error}</Copy><Button label="Try again" secondary onPress={() => setVersion((value) => value + 1)} /></Card>
      : company && <>
        <View style={[styles.hero, { backgroundColor: c.card, borderColor: c.border }]}>
          <View style={{ gap: 6, flexShrink: 1 }}>
            <Heading>{company.name}</Heading>
            <Copy>{pagesSetupPending ? company.default_timezone : connectedCount + ' connected · ' + pages.length + ' total pages · ' + company.default_timezone}</Copy>
          </View>
          {managePeople && !pagesSetupPending && <View style={styles.tabs}>
            <Button label="Connect my accounts" onPress={() => setSection('Connections')} />
            <Button label="Request client access" secondary onPress={() => setSection('Clients')} />
          </View>}
          {isClient && pendingPlatforms.length > 0 && !pagesSetupPending &&
            <Button label={'Connect ' + pendingPlatforms.length + ' requested platform' + (pendingPlatforms.length === 1 ? '' : 's')}
              onPress={() => setSection('Connections')} />}
        </View>
        {pagesSetupPending ? <Card>
          <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>Company pages setup is pending</Text>
          <Copy>{managePeople
            ? 'Apply the company workspaces migration in Supabase, then check setup again.'
            : 'Ask a workspace admin to finish setting up company pages.'}</Copy>
          <Button label={loading ? 'Checking setup…' : 'Check setup again'} secondary disabled={loading}
            onPress={() => setVersion((value) => value + 1)} />
        </Card> : <>
        <View accessibilityRole="tablist" style={styles.tabs}>
          {(['Pages', ...(managePeople || isClient ? ['Connections'] : []), 'Posts', 'Live feed', ...(canPublish ? ['Publish'] : []), ...(managePeople ? ['People', 'Clients'] : [])] as Section[]).map((item) =>
            <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === section }} onPress={() => setSection(item)}
              style={[styles.tab, { borderColor: item === section ? c.accentText : c.border, backgroundColor: c.card }]}>
              <Text style={{ color: item === section ? c.accentText : c.text, fontWeight: '700' }}>{item}</Text>
            </Pressable>)}
        </View>
        {section === 'Connections' && (managePeople || isClient) && <>
          {!!requestError && <Copy error>{requestError}</Copy>}
          <SocialConnect key={id} companyId={id} pages={pages} returnedAttempt={returnedAttempt}
            allowedPlatforms={isClient ? pendingPlatforms : platforms} manageExisting={managePeople}
            onRequest={managePeople ? () => setSection('Clients') : undefined}
            onChanged={() => { router.setParams({ social_attempt: undefined }); setVersion((value) => value + 1); }} />
        </>}
        {section === 'Pages' && <>
          {adding && managePeople && <Card>
            <Text style={[styles.title, { color: c.text }]}>Add {platformLabel[adding]} page</Text>
            <Field label="Page name" value={name} onChangeText={setName} maxLength={120} placeholder={company.name} />
            <Field label="Public profile link" value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" placeholder="https://" />
            {!!pageError && <Copy error>{pageError}</Copy>}
            <Button label={saving ? 'Saving…' : 'Add page'} disabled={saving} onPress={() => void add()} />
            <Button label="Cancel" secondary disabled={saving} onPress={() => setAdding(undefined)} />
          </Card>}
          <View style={styles.grid}>
            {platforms.filter((platform) => managePeople || pages.some((page) => page.platform === platform)).map((platform) =>
              <View key={platform} style={[styles.panel, { borderColor: c.border, backgroundColor: c.card }]}>
                <View style={styles.platformHeading}>
                  <View aria-hidden style={[styles.dot, { backgroundColor: accents[platform], borderColor: c.border }]} />
                  <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>{platformLabel[platform]}</Text>
                </View>
                {pages.filter((page) => page.platform === platform).map((page) =>
                  <View key={page.id} style={{ gap: 4, borderTopWidth: 1, borderColor: c.border, paddingTop: 10 }}>
                    <Text style={{ color: c.text, fontWeight: '700' }}>{page.display_name}</Text>
                    <Text style={[styles.state, { borderColor: c.border, color: pageConnectionStatus(page) === 'Connected' ? c.accentText : c.muted }]}>
                      {pageConnectionStatus(page)}
                    </Text>
                    {page.profile_url && <Pressable accessibilityRole="link" onPress={() => {
                      void Linking.openURL(page.profile_url!).catch(() => setPageError('Could not open the page link.'));
                    }}><Text style={{ color: c.accentText, fontWeight: '700', lineHeight: 26 }}>Open profile ↗</Text></Pressable>}
                  </View>)}
                {!pages.some((page) => page.platform === platform) && <Copy>Not connected</Copy>}
                {managePeople && <Button label={'Connect or manage ' + platformLabel[platform]} onPress={() => setSection('Connections')} />}
                {managePeople && <Button label={'Save ' + platformLabel[platform] + ' profile link'} secondary disabled={saving} onPress={() => start(platform)} />}
              </View>)}
          </View>
          {!adding && !!pageError && <Copy error>{pageError}</Copy>}
        </>}
        {(section === 'Live feed' || (section === 'Publish' && canPublish)) && <>
          {livePages.length > 0 ? <Card>
            <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>Choose a connected page</Text>
            <View style={styles.tabs}>
              {livePages.map((page) => <Pressable key={page.id} accessibilityRole="radio" accessibilityState={{ checked: page.id === selectedLive?.id }}
                onPress={() => setLiveAccount(page.id)} style={[styles.tab, { borderColor: page.id === selectedLive?.id ? c.accentText : c.border }]}>
                <Text style={{ color: page.id === selectedLive?.id ? c.accentText : c.text }}>{platformLabel[page.platform]} · {page.display_name}</Text>
              </Pressable>)}
            </View>
          </Card> : <Card><Copy>No connected pages are available. Connect an account from Pages.</Copy></Card>}
          {section === 'Live feed' && selectedLive && <SocialFeed key={selectedLive.id} page={selectedLive} timeZone={company.default_timezone} />}
          {section === 'Publish' && canPublish && selectedLive && profile &&
            <SocialPublish key={selectedLive.id} companyId={company.id} actorId={profile.id} page={selectedLive} />}
        </>}
        {section === 'Clients' && managePeople && <CompanyClientInvites key={id} companyId={id}
          ownEmail={session?.user.email} onConnectOwn={() => setSection('Connections')} />}
        {section === 'Posts' && <>
          {(superAdmin || profile?.role === 'manager') && pages.length > 0 &&
            <Button label={creatingPost ? 'Close draft' : 'New draft'} secondary={creatingPost} onPress={() => setCreatingPost(!creatingPost)} />}
          {creatingPost && (superAdmin || profile?.role === 'manager') && <CompanyDraft key={id} companyId={id} pages={pages}
            onSave={() => { setCreatingPost(false); setPostVersion((current) => current + 1); }} />}
          <CompanyPosts key={id + ':' + postVersion} companyId={id} pages={pages} canEdit={superAdmin} timeZone={company.default_timezone} />
        </>}
        {section === 'People' && managePeople && <CompanyManagerAssignments key={id} companyId={id} pages={pages} canRemove={superAdmin} />}
        </>}
      </>}
  </Screen>;
}

const styles = StyleSheet.create({
  hero: { borderWidth: 1, borderRadius: 18, padding: 20, gap: 14, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' },
  state: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 8, fontSize: 12, fontWeight: '700' },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tab: { borderWidth: 1, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  panel: { flexGrow: 1, flexBasis: 315, borderWidth: 1, borderRadius: 16, padding: 17, gap: 13 },
  platformHeading: { flexDirection: 'row', gap: 9, alignItems: 'center' },
  dot: { width: 12, height: 12, borderWidth: 1, borderRadius: 6 },
  title: { fontSize: 18, fontWeight: '700' },
});
