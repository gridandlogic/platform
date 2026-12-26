import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { errorMessage } from '../lib/auth';
import { platformLabel, type SocialPage } from '../lib/companies';
import { social, type SocialJob, type TikTokOptions } from '../lib/liveSocial';
import { supabase } from '../lib/supabase';
import { Button, Card, Copy, Field, useColors } from './ui';

const formats = {
  facebook: ['text', 'image'], instagram: ['image', 'video'], linkedin: ['text'],
  threads: ['text', 'image', 'video'], tiktok: ['video'], youtube: ['video'],
} as const;
const labels: Record<string, string> = {
  text: 'Text', image: 'Image', video: 'Video', private: 'Private', unlisted: 'Unlisted', public: 'Public',
  PUBLIC_TO_EVERYONE: 'Everyone', MUTUAL_FOLLOW_FRIENDS: 'Friends', FOLLOWER_OF_CREATOR: 'Followers', SELF_ONLY: 'Only me',
  none: 'No promotion', own: 'My brand', partner: 'Another brand', both: 'Both',
};
const statusLabels = {
  started: 'Sending', processing: 'Processing', posted: 'Published', inbox: 'Open TikTok to finish publishing', failed: 'Failed', unknown: 'Check platform',
};

function Choice({ items, value, onChange }: { items: readonly string[]; value: string; onChange: (item: string) => void }) {
  const c = useColors();
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
    {items.map((item) => <Pressable key={item} accessibilityRole="radio" accessibilityState={{ checked: value === item }}
      onPress={() => onChange(item)} style={{ padding: 10, borderRadius: 999, borderWidth: 1, borderColor: item === value ? c.accentText : c.border }}>
      <Text style={{ color: item === value ? c.accentText : c.text, fontWeight: '700' }}>{labels[item] ?? item}</Text>
    </Pressable>)}
  </View>;
}

function Toggle({ label, value, disabled, onChange }: { label: string; value: boolean; disabled?: boolean; onChange: () => void }) {
  const c = useColors();
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value, disabled }} disabled={disabled}
    onPress={onChange} style={{ paddingVertical: 7, opacity: disabled ? .55 : 1 }}>
    <Text style={{ color: value ? c.accentText : c.text }}>{value ? '✓' : '○'}  {label}</Text>
  </Pressable>;
}

export function SocialPublish({ companyId, actorId, page }: { companyId: string; actorId: string; page: SocialPage }) {
  const c = useColors();
  const youtube = page.platform === 'youtube';
  const tiktok = page.platform === 'tiktok';
  const [format, setFormat] = useState<string>(formats[page.platform][0]);
  const [caption, setCaption] = useState('');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset>();
  const [privacy, setPrivacy] = useState('');
  const [audience, setAudience] = useState('');
  const [creator, setCreator] = useState<TikTokOptions>();
  const [disclosure, setDisclosure] = useState('');
  const [aiGenerated, setAiGenerated] = useState(false);
  const [comments, setComments] = useState(false);
  const [duet, setDuet] = useState(false);
  const [stitch, setStitch] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [jobs, setJobs] = useState<SocialJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [check, setCheck] = useState<string>();
  const [auto, setAuto] = useState<{ id: string; remaining: number }>();
  const [error, setError] = useState('');
  const [jobError, setJobError] = useState('');
  const [prepared, setPrepared] = useState<{ key: string; media?: { mediaUrl?: string; mediaPath?: string } }>();
  const [result, setResult] = useState<SocialJob>();
  const max = { facebook: 10000, instagram: 2200, linkedin: 3000, threads: 500, tiktok: 2200, youtube: 5000 }[page.platform];

  function changed() { setConfirmed(false); setPrepared(undefined); }
  useEffect(() => {
    let live = true;
    void social<SocialJob[]>('jobs', { accountId: page.id }).then((data) => {
      if (live) setJobs((current) => [...current, ...data.filter((item) => !current.some((old) => old.id === item.id))]);
    }).catch((failure) => { if (live) setJobError(errorMessage(failure)); });
    return () => { live = false; };
  }, [page.id]);

  function remember(job: SocialJob) {
    setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)].slice(0, 15));
    setResult((current) => current?.id === job.id ? job : current);
  }

  useEffect(() => {
    if (!auto || auto.remaining === 0 || check) return;
    let live = true;
    const timer = setTimeout(() => {
      void social<SocialJob>('advance', { accountId: page.id, jobId: auto.id }).then((job) => {
        if (!live) return;
        remember(job);
        setAuto(job.stage === 'processing' ? { id: job.id, remaining: auto.remaining - 1 } : undefined);
      }).catch((failure) => { if (live) { setJobError(errorMessage(failure)); setAuto(undefined); } });
    }, 6000);
    return () => { live = false; clearTimeout(timer); };
  }, [page.id, auto, check]);

  async function getCreator() {
    if (fetching) return;
    setFetching(true); setError('');
    try {
      const current = await social<TikTokOptions>('creator', { accountId: page.id });
      setCreator(current); setPrivacy(''); changed();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setFetching(false); }
  }
  async function pick() {
    const mediaTypes = format === 'video' ? 'video/mp4' : page.platform === 'instagram' ? 'image/jpeg' : ['image/jpeg', 'image/png'];
    try {
      const answer = await DocumentPicker.getDocumentAsync({ type: mediaTypes, copyToCacheDirectory: true });
      if (!answer.canceled) { changed(); setFile(answer.assets[0]); }
    } catch (failure) { setError(errorMessage(failure)); }
  }
  async function upload(asset: DocumentPicker.DocumentPickerAsset) {
    const sizeLimit = format === 'video' ? 20 * 1024 * 1024 : 8 * 1024 * 1024;
    if (asset.size && asset.size > sizeLimit) throw new Error('Choose a file under ' + sizeLimit / (1024 * 1024) + ' MB.');
    const extension = format === 'video' ? 'mp4' : /\.png$/i.test(asset.name) ? 'png' : 'jpg';
    const allowed = extension === 'mp4' ? /\.mp4$/i : extension === 'png' ? /\.png$/i : /\.jpe?g$/i;
    if (!allowed.test(asset.name)) throw new Error('Choose a JPG, PNG, or MP4 file of the selected type.');
    const contentType = extension === 'mp4' ? 'video/mp4' : extension === 'png' ? 'image/png' : 'image/jpeg';
    const response = await fetch(asset.uri);
    if (!response.ok) throw new Error('Could not read this file.');
    const bytes = await response.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > sizeLimit) throw new Error('The selected file has an invalid size.');
    const path = companyId + '/' + actorId + '/' + Crypto.randomUUID() + '.' + extension;
    const privateVideo = youtube || tiktok;
    const bucket = supabase.storage.from(privateVideo ? 'social-video-upload' : 'post-media');
    const { error } = await bucket.upload(path, bytes, { contentType, upsert: false });
    if (error) throw error;
    return privateVideo ? { mediaPath: path } : { mediaUrl: bucket.getPublicUrl(path).data.publicUrl };
  }
  async function submit() {
    if (!confirmed || busy || result) return;
    setBusy(true); setError('');
    try {
      const current = prepared ?? { key: Crypto.randomUUID() };
      setPrepared(current);
      const media = current.media ?? (file ? await upload(file) : undefined);
      setPrepared({ key: current.key, media });
      const job = await social<SocialJob>('publish', { accountId: page.id, requestKey: current.key,
        post: { mediaType: format, ...media, caption, title, privacy, confirmed,
          disclosure, aiGenerated, allowComments: comments, allowDuet: duet, allowStitch: stitch,
          madeForKids: audience === 'Yes' },
      });
      setResult(job); remember(job);
      if (job.stage === 'processing') setAuto({ id: job.id, remaining: 8 });
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  async function advance(jobId: string) {
    setCheck(jobId); setJobError(''); setAuto(undefined);
    try { remember(await social<SocialJob>('advance', { accountId: page.id, jobId })); }
    catch (failure) { setJobError(errorMessage(failure)); }
    finally { setCheck(undefined); }
  }

  const ready = (format !== 'text' ? !!file : !!caption.trim()) && (!tiktok || !!(creator && (creator.mode === 'inbox' || (privacy && disclosure))))
    && (!youtube || !!(privacy && audience && title.trim()));
  const locked = busy || !!result;
  return <>
    <Card>
      <Text accessibilityRole="header" style={{ color: c.text, fontSize: 20, fontWeight: '700' }}>Publish to {page.display_name}</Text>
      <Copy>{platformLabel[page.platform]}</Copy>
      {result ? <>
        <Copy error={result.stage === 'failed' || result.stage === 'unknown'}>
          {statusLabels[result.stage]}{result.error_message ? ' · ' + result.error_message : ''}
        </Copy>
        <Button label="Compose another post" secondary onPress={() => {
          setCaption(''); setTitle(''); setFile(undefined); setPrivacy(''); setAudience(''); setDisclosure('');
          setAiGenerated(false); setComments(false); setDuet(false); setStitch(false); setResult(undefined); changed();
        }} />
      </> : <>
        <View pointerEvents={locked ? 'none' : 'auto'} style={{ gap: 12 }}>
          {formats[page.platform].length > 1 && <Choice items={formats[page.platform]} value={format}
            onChange={(item) => { if (item !== format) { setFormat(item); setFile(undefined); changed(); } }} />}
          {youtube && <Field label="Video title" value={title} onChangeText={(value) => { setTitle(value); changed(); }} maxLength={100} />}
          {(!tiktok || creator?.mode === 'direct') && <Field label={youtube ? 'Description' : 'Caption'} value={caption} multiline maxLength={max}
            onChangeText={(value) => { setCaption(value); changed(); }} style={{ minHeight: 100, paddingTop: 12 }} />}
          {format !== 'text' && <>
            <Button label={file?.name ?? (format === 'video' ? 'Choose MP4 video' : 'Choose image')} secondary disabled={busy} onPress={() => void pick()} />
            <Copy>{format === 'video' ? 'MP4 up to 20 MB' : page.platform === 'instagram' ? 'JPEG up to 8 MB' : 'JPEG or PNG up to 8 MB'}</Copy>
          </>}
          {youtube && <>
            <Copy>Video visibility</Copy><Choice items={['private', 'unlisted', 'public']} value={privacy} onChange={(value) => { setPrivacy(value); changed(); }} />
            <Copy>Is this video made for kids?</Copy><Choice items={['Yes', 'No']} value={audience} onChange={(value) => { setAudience(value); changed(); }} />
          </>}
          {tiktok && (!creator ? <Button label={fetching ? 'Loading…' : 'Load TikTok posting options'} secondary disabled={fetching} onPress={() => void getCreator()} /> : creator.mode === 'inbox' ?
            <Copy>Finish the caption and publish from the notification in your TikTok inbox.</Copy> : <>
            <Copy>{[creator.nickname, creator.username ? '@' + creator.username : '', creator.maxSeconds ? 'Maximum ' + creator.maxSeconds + ' seconds' : ''].filter(Boolean).join(' · ')}</Copy>
            <Copy>Who can view this video?</Copy><Choice items={creator.privacy} value={privacy} onChange={(value) => { setPrivacy(value); changed(); }} />
            <Toggle label="Allow comments" disabled={creator.commentDisabled} value={comments} onChange={() => { setComments(!comments); changed(); }} />
            <Toggle label="Allow Duet" disabled={creator.duetDisabled} value={duet} onChange={() => { setDuet(!duet); changed(); }} />
            <Toggle label="Allow Stitch" disabled={creator.stitchDisabled} value={stitch} onChange={() => { setStitch(!stitch); changed(); }} />
            <Copy>Content disclosure</Copy><Choice items={['none', 'own', 'partner', 'both']} value={disclosure} onChange={(value) => { setDisclosure(value); changed(); }} />
            <Toggle label="AI-generated content" value={aiGenerated} onChange={() => { setAiGenerated(!aiGenerated); changed(); }} />
            <Button label="TikTok Music Usage Confirmation" secondary onPress={() => void openPolicy('https://www.tiktok.com/legal/page/global/music-usage-confirmation/en')} />
            {['own', 'partner', 'both'].includes(disclosure) && <Button label="TikTok Branded Content Policy" secondary onPress={() => void openPolicy('https://www.tiktok.com/legal/page/global/bc-policy/en')} />}
          </>)}
          <Toggle label={tiktok ? creator?.mode === 'inbox' ? 'Send this video to my TikTok inbox' : 'I agree to the TikTok policies shown and want to publish this post' : 'I confirm this post is ready to publish'} value={confirmed} onChange={() => setConfirmed(!confirmed)} />
        </View>
        {!!error && <Copy error>{error}</Copy>}
        <Button label={busy ? 'Sending…' : creator?.mode === 'inbox' ? 'Send to TikTok inbox' : 'Publish now'} disabled={locked || !ready || !confirmed} onPress={() => void submit()} />
      </>}
    </Card>
    <Card>
      <Text accessibilityRole="header" style={{ color: c.text, fontSize: 20, fontWeight: '700' }}>Your publishing activity</Text>
      {!!jobError && <Copy error>{jobError}</Copy>}
      {!jobs.length && <Copy>No publishing attempts for this page.</Copy>}
      {jobs.map((job) => <View key={job.id} style={{ borderTopWidth: 1, borderColor: c.border, paddingTop: 10, gap: 7 }}>
        <Copy error={job.stage === 'failed' || job.stage === 'unknown'}>{statusLabels[job.stage]}{job.error_message ? ' · ' + job.error_message : ''}</Copy>
        {job.remote_id && <Copy>Provider reference {job.remote_id}</Copy>}
        {['processing', 'started'].includes(job.stage) && <Button label={check === job.id ? 'Checking…' : 'Check publishing status'} secondary disabled={!!check}
          onPress={() => void advance(job.id)} />}
      </View>)}
    </Card>
  </>;

  async function openPolicy(url: string) {
    try { await Linking.openURL(url); }
    catch { setError('Could not open the TikTok policy.'); }
  }
}
