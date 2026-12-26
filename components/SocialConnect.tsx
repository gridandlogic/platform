import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { errorMessage } from '../lib/auth';
import { platforms, platformLabel, pageConnectionStatus, type PlatformId, type SocialPage } from '../lib/companies';
import { social, type ConnectionStatus } from '../lib/liveSocial';
import { Button, Card, Copy, useColors } from './ui';

type Attempt = { id: string; pageId?: string };
type Props = {
  companyId: string; pages: SocialPage[]; returnedAttempt?: string;
  allowedPlatforms?: readonly PlatformId[]; manageExisting?: boolean;
  onRequest?: () => void;
  onChanged: () => void;
};

export function SocialConnect({ companyId, pages, returnedAttempt, onChanged,
  allowedPlatforms = platforms, manageExisting = true, onRequest }: Props) {
  const c = useColors();
  const [attempt, setAttempt] = useState<Attempt>();
  const [status, setStatus] = useState<ConnectionStatus>();
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [selectedPage, setSelectedPage] = useState<SocialPage>();
  const [remove, setRemove] = useState<SocialPage>();
  const [showReconnect, setShowReconnect] = useState(false);
  const [error, setError] = useState('');
  const storageKey = 'gridlogic.socialAttempt:' + companyId;

  useEffect(() => {
    let live = true;
    void AsyncStorage.getItem(storageKey).then((json) => {
      if (!live) return;
      const previous = json ? JSON.parse(json) as Attempt : undefined;
      if (returnedAttempt && returnedAttempt !== previous?.id) setAttempt({ id: returnedAttempt });
      else if (previous) setAttempt(previous);
    }).catch(() => { if (live && returnedAttempt) setAttempt({ id: returnedAttempt }); });
    return () => { live = false; };
  }, [returnedAttempt, storageKey]);

  useEffect(() => {
    const id = attempt?.id;
    if (!id) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    setChecking(true);
    setStatus(undefined);
    setError('');
    async function check() {
      try {
        const result = await social<ConnectionStatus>('status', { companyId, attempt: id });
        if (!live) return;
        setStatus(result);
        if ((result.phase === 'waiting' || result.phase === 'exchanging') && retries++ < 5) {
          timer = setTimeout(check, 2000);
          return;
        }
      } catch (failure) {
        if (live) setError(errorMessage(failure));
      }
      if (live) setChecking(false);
    }
    void check();
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [attempt?.id, companyId]);

  const working = busy || checking;

  async function run(work: () => Promise<void>) {
    if (working) return;
    setBusy(true);
    setError('');
    try { await work(); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  async function read(id: string) {
    setStatus(await social<ConnectionStatus>('status', { companyId, attempt: id }));
  }
  async function start(platform: PlatformId, pageId?: string) {
    const result = await social<{ url: string; attempt: string }>('start', { companyId, platform });
    const next = { id: result.attempt, pageId };
    await AsyncStorage.setItem(storageKey, JSON.stringify(next));

    setStatus(undefined);
    if (Platform.OS === 'web') window.location.assign(result.url);
    else {
      await WebBrowser.openBrowserAsync(result.url);
      setAttempt(next);
    }
  }
  async function clear() {
    await AsyncStorage.removeItem(storageKey);
    setAttempt(undefined); setStatus(undefined); setSelectedPage(undefined);
  }

  const platformHelp = status?.message === 'The provider did not return any eligible accounts.' &&
    (status.platform === 'facebook' || status.platform === 'instagram')
    ? status.platform === 'facebook'
      ? 'Sign in with the Facebook profile that manages the Page and include that Page when Meta asks which assets to share.'
      : 'Sign in with the Instagram Business or Creator account you want to connect.'
    : '';

  const visiblePlatforms = platforms.filter((platform) => allowedPlatforms.includes(platform) || pages.some((page) => page.platform === platform));

  const connected = visiblePlatforms.filter(platform =>
    pages.some(page => page.platform === platform && pageConnectionStatus(page) === 'Connected'));

  return <Card>
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={{ color: c.text, fontSize: 22, fontWeight: '800' }}>Social accounts</Text>
      {!!visiblePlatforms.length && <Text accessibilityLiveRegion="polite" style={{ color: c.accentText, fontWeight: '700' }}>
        {connected.length} of {visiblePlatforms.length} platforms connected
      </Text>}
      <Copy>{manageExisting ? 'Connect your accounts directly or invite a client by email. Saved links still need authorization.'
        : 'Authorize the platforms requested for this company. Each opens its own permission screen.'}</Copy>
    </View>
    {onRequest && <Button label="Request client access" secondary disabled={working} onPress={onRequest} />}
    {!!error && <Copy error>{error}</Copy>}
    {attempt && <>
      {(!error || status) && <Copy error={status?.phase === 'failed'}>{checking ? 'Checking authorization…' : status?.phase === 'ready' ? 'Choose which account to connect to this company.' :
        status?.phase === 'failed' ? status.message || 'Authorization did not complete.' :
        status?.phase === 'saved' ? 'This authorization was already used.' : 'After authorizing with the platform, check the connection here.'}</Copy>}
      {!!platformHelp && <Copy>{platformHelp}</Copy>}
      {status?.phase === 'ready' ? status.accounts.map((account) =>
        <Button key={account.id} label={'Connect ' + account.name} disabled={working} onPress={() => void run(async () => {
          await social('save', { attempt: attempt.id, selection: account.id, pageId: attempt.pageId });
          await clear();
          onChanged();
        })} />
      ) : status?.phase !== 'failed' && status?.phase !== 'saved' &&
        <Button label={checking ? 'Checking connection…' : 'Check connection'} disabled={working} onPress={() => void run(() => read(attempt.id))} />}
      <Button label="Dismiss attempt" secondary disabled={working} onPress={() => void run(async () => {
        await clear();
        onChanged();
      })} />
    </>}
    {<>
      {!allowedPlatforms.length && <Copy>No platforms are waiting for your authorization.</Copy>}
      <View style={styles.platformGrid}>
        {visiblePlatforms.map((platform) => {
          const accounts = pages.filter((page) => page.platform === platform);
          const canConnect = allowedPlatforms.includes(platform);
          const active = connected.includes(platform);
          return <View key={platform} style={[styles.platform, { borderColor: c.border, backgroundColor: c.bg }]}>
            <Text accessibilityRole="header" style={[styles.platformName, { color: c.text }]}>{platformLabel[platform]}</Text>
            <View style={styles.account}>
              <View style={[styles.dot, { backgroundColor: active ? c.accentText : c.muted }]} />
              <Text style={{ color: active ? c.accentText : c.muted, fontWeight: '600' }}>{active ? 'Connected' : 'Not connected'}</Text>
            </View>
            {platform === 'instagram' && !active && canConnect && <Copy>Sign in with your Instagram Business or Creator account.</Copy>}
            {accounts.map((page) => {
              const state = pageConnectionStatus(page);
              return <View key={page.id} style={styles.account}>
                <Text style={{ color: c.text, flexShrink: 1 }}>{page.display_name}</Text>
                {state !== 'Connected' && <Text style={[styles.badge, { color: c.muted, borderColor: c.border }]}>
                  {state}
                </Text>}
                {state === 'Connected' && <Text accessibilityLabel="Authorized" style={{ color: c.accentText }}>✓</Text>}
              </View>;
            })}
            <View style={{ flex: 1 }} />
            {canConnect && <Button label={active ? 'Add another account' : 'Connect ' + platformLabel[platform]}
              secondary={active} disabled={working} onPress={() => void run(() => start(platform))} />}
          </View>;
        })}
      </View>
      {manageExisting && !!pages.length && <Button label={showReconnect ? 'Hide existing pages' : 'Manage existing pages'} secondary onPress={() => setShowReconnect(!showReconnect)} />}
      {manageExisting && showReconnect && pages.map((page) => <View key={page.id} style={{ gap: 8, borderTopWidth: 1, borderColor: c.border, paddingTop: 10 }}>
        <Text style={{ color: c.text, fontWeight: '700' }}>{platformLabel[page.platform]} · {page.display_name}</Text>
        <Copy>{pageConnectionStatus(page)}</Copy>
        {selectedPage?.id === page.id && <Copy>Choose the matching provider account to keep this page’s assignments.</Copy>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button label={selectedPage?.id === page.id ? 'Authorize page' : 'Connect this page'} secondary disabled={working}
            onPress={() => selectedPage?.id === page.id ? void run(() => start(page.platform, page.id)) : setSelectedPage(page)} />
          {!page.disconnected_at && <Button label={remove?.id === page.id ? 'Confirm disconnect' : 'Disconnect'} secondary disabled={working}
            onPress={() => remove?.id === page.id ? void run(async () => {
              await social('disconnect', { accountId: page.id }); setRemove(undefined); onChanged();
            }) : setRemove(page)} />}
          {remove?.id === page.id && <Button label="Keep connection" secondary onPress={() => setRemove(undefined)} />}
        </View>
      </View>)}
    </>}
  </Card>;
}

const styles = StyleSheet.create({
  dot: { width: 8, height: 8, borderRadius: 4 },
  platformGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  platform: { flexBasis: 250, flexGrow: 1, flexShrink: 1, minWidth: 0, borderWidth: 1, borderRadius: 12, padding: 16, gap: 10 },
  platformName: { fontSize: 18, fontWeight: '800' },
  account: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  badge: { borderWidth: 1, borderRadius: 99, fontWeight: '700', fontSize: 12, paddingHorizontal: 8, paddingVertical: 4 },
});
