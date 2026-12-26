import {
  call, SocialError, facebookApi, instagramApi, threadsApi, tikTokApi, tikTokDirect, linkedinApi, linkedinHeaders, withQuery,
} from './providers.mjs';

const videoLimit = 20 * 1024 * 1024;

function checkedMedia(input, origin, company, actor, expected) {
  let url;
  try { url = new URL(input); } catch { throw new SocialError('Upload a media file for this post.'); }
  const prefix = '/storage/v1/object/public/post-media/' + company + '/' + actor + '/';
  if (url.origin !== origin || url.search || url.hash || !url.pathname.startsWith(prefix)
      || !/^[0-9a-f-]{36}\.(jpg|png|mp4)$/.test(url.pathname.slice(prefix.length))
      || !url.pathname.endsWith('.' + expected)) {
    throw new SocialError('Upload your own ' + expected.toUpperCase() + ' file to this company.');
  }
  return url.href;
}

export function validatePost(platform, input, origin, company, actor) {
  const type = input?.mediaType;
  const supported = {
    facebook: ['text', 'image'], instagram: ['image', 'video'], linkedin: ['text'],
    threads: ['text', 'image', 'video'], tiktok: ['video'], youtube: ['video'],
  };
  if (!supported[platform]?.includes(type)) throw new SocialError('Choose a supported format for this platform.');
  const caption = typeof input.caption === 'string' ? input.caption.trim() : '';
  const limits = { facebook: 10000, instagram: 2200, linkedin: 3000, threads: 500, tiktok: 2200, youtube: 5000 };
  if ((type === 'text' && !caption) || caption.length > limits[platform]) {
    throw new SocialError('Enter a caption within the ' + limits[platform] + ' character limit.');
  }
  if (input.confirmed !== true) throw new SocialError('Confirm that you want to publish to this account.');
  const privateVideo = ['tiktok', 'youtube'].includes(platform);
  const mediaPath = privateVideo && typeof input.mediaPath === 'string' ? input.mediaPath : null;
  if (privateVideo && (!mediaPath?.startsWith(company + '/' + actor + '/') ||
      !/^[0-9a-f-]{36}\.mp4$/.test(mediaPath.split('/').at(-1)) || mediaPath.split('/').length !== 3)) {
    throw new SocialError('Upload your own MP4 file to this company.');
  }
  const mediaUrl = type === 'text' || privateVideo ? null :
    checkedMedia(input.mediaUrl, origin, company, actor, type === 'video' ? 'mp4' : String(input.mediaUrl).endsWith('.jpg') ? 'jpg' : 'png');
  if (platform === 'instagram' && type === 'image' && !mediaUrl.endsWith('.jpg')) {
    throw new SocialError('Instagram requires a JPEG image.');
  }
  if (platform === 'tiktok' && tikTokDirect() && (!['PUBLIC_TO_EVERYONE','MUTUAL_FOLLOW_FRIENDS','FOLLOWER_OF_CREATOR','SELF_ONLY'].includes(input.privacy)
      || !['none','own','partner','both'].includes(input.disclosure) || typeof input.aiGenerated !== 'boolean'
      || ['allowComments', 'allowDuet', 'allowStitch'].some((key) => typeof input[key] !== 'boolean'))) {
    throw new SocialError('Choose TikTok privacy and disclosure settings before publishing.');
  }
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (platform === 'youtube' && (!title || title.length > 100 || /[<>]/.test(title + caption)
      || !['private','unlisted','public'].includes(input.privacy) || typeof input.madeForKids !== 'boolean')) {
    throw new SocialError('Enter a YouTube title and choose visibility and audience.');
  }
  return { ...input, mediaType: type, caption, mediaUrl, mediaPath, title };
}

async function video(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(18000) });
  const length = Number(response.headers.get('content-length'));
  if (!response.ok || !length || length > videoLimit || response.headers.get('content-type')?.split(';')[0] !== 'video/mp4') {
    throw new SocialError('Upload an MP4 video no larger than 20 MB.');
  }
  const reader = response.body?.getReader();
  const bytes = new Uint8Array(length);
  let offset = 0;
  if (!reader) throw new SocialError('The video could not be read.');
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > length) throw new SocialError('The video size did not match the upload.');
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally { await reader.cancel().catch(() => {}); }
  if (offset !== length) throw new SocialError('The video download stopped early.');
  return bytes;
}

export async function creatorInfo(token) {
  if (!tikTokDirect()) return { mode: 'inbox' };
  const { value } = await call(tikTokApi() + '/post/publish/creator_info/query/', { token, json: {} });
  const data = value.data ?? {};
  return {
    mode: 'direct', username: data.creator_username, nickname: data.creator_nickname,
    privacy: data.privacy_level_options ?? [], maxSeconds: data.max_video_post_duration_sec,
    commentDisabled: Boolean(data.comment_disabled), duetDisabled: Boolean(data.duet_disabled),
    stitchDisabled: Boolean(data.stitch_disabled),
  };
}
function posted(id) {
  if (!id) throw new Error('The provider did not confirm publication.');
  return { stage: 'posted', remote_id: String(id) };
}
function processing(id) {
  if (!id) throw new Error('The provider did not return a processing reference.');
  return { stage: 'processing', provider_reference: String(id) };
}

export async function startPublish(platform, id, token, post, directInstagram = false) {
  const author = encodeURIComponent(id);
  if (platform === 'facebook') {
    const fields = post.mediaType === 'text' ? { message: post.caption } : { url: post.mediaUrl, caption: post.caption };
    const { value } = await call(facebookApi() + '/' + author + (post.mediaType === 'text' ? '/feed' : '/photos'), {
      token, form: fields,
    });
    return posted(value.post_id ?? value.id);
  }
  if (platform === 'instagram') {
    const media = post.mediaType === 'image' ? { image_url: post.mediaUrl } : { video_url: post.mediaUrl, media_type: 'REELS' };
    const { value } = await call(instagramApi(directInstagram) + '/' + author + '/media', { token, form: { ...media, caption: post.caption } });
    return processing(value.id);
  }
  if (platform === 'threads') {
    const media = post.mediaType === 'text' ? {} : post.mediaType === 'image' ? { image_url: post.mediaUrl } : { video_url: post.mediaUrl };
    const { value } = await call(threadsApi() + '/' + author + '/threads', {
      token, form: { media_type: post.mediaType.toUpperCase(), text: post.caption, ...media },
    });
    return processing(value.id);
  }
  if (platform === 'linkedin') {
    const { value, headers } = await call(linkedinApi() + '/posts', {
      token, headers: linkedinHeaders(), json: {
        author: id, commentary: post.caption, visibility: 'PUBLIC', lifecycleState: 'PUBLISHED',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        isReshareDisabledByAuthor: false,
      },
    });
    return posted(headers.get('x-restli-id') ?? value.id);
  }
  if (platform === 'tiktok') {
    const creator = await creatorInfo(token);
    if (creator.mode === 'direct' && (!creator.privacy.includes(post.privacy) || (['partner', 'both'].includes(post.disclosure) && post.privacy === 'SELF_ONLY'))) {
      throw new SocialError('TikTok does not allow the chosen visibility for this post.');
    }
    const bytes = await video(post.mediaUrl);
    const endpoint = creator.mode === 'direct' ? '/post/publish/video/init/' : '/post/publish/inbox/video/init/';
    const { value } = await call(tikTokApi() + endpoint, { token, json: {
      ...(creator.mode === 'direct' ? { post_info: {
        title: post.caption, privacy_level: post.privacy, is_aigc: post.aiGenerated,
        disable_comment: creator.commentDisabled || !post.allowComments,
        disable_duet: creator.duetDisabled || !post.allowDuet,
        disable_stitch: creator.stitchDisabled || !post.allowStitch,
        brand_content_toggle: ['partner', 'both'].includes(post.disclosure),
        brand_organic_toggle: ['own', 'both'].includes(post.disclosure),
      } } : {}),
      source_info: { source: 'FILE_UPLOAD', video_size: bytes.length, chunk_size: bytes.length, total_chunk_count: 1 },
    } });
    const upload = new URL(value.data?.upload_url);
    if (upload.protocol !== 'https:' || upload.username || upload.password || upload.port ||
        !/(^|\.)(tiktokapis\.com|tiktokv\.com)$/.test(upload.hostname)) throw new Error('Unexpected TikTok upload host.');
    const response = await fetch(upload, { method: 'PUT', body: bytes, redirect: 'error', signal: AbortSignal.timeout(55000),
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length),
        'Content-Range': 'bytes 0-' + (bytes.length - 1) + '/' + bytes.length } });
    if (!response.ok) throw new Error('TikTok did not confirm the video upload.');
    return processing(value.data?.publish_id);
  }

  const bytes = await video(post.mediaUrl);
  const { headers } = await call('https://www.googleapis.com/upload/youtube/v3/videos', {
    params: { part: 'snippet,status', uploadType: 'resumable' }, token,
    headers: { 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(bytes.length) },
    json: { snippet: { title: post.title, description: post.caption, categoryId: '22' },
      status: { privacyStatus: post.privacy, selfDeclaredMadeForKids: post.madeForKids } },
  });
  const upload = new URL(headers.get('location'));
  if (upload.protocol !== 'https:' || upload.username || upload.password || upload.port ||
      !/(^|\.)googleapis\.com$/.test(upload.hostname)) throw new Error('Unexpected YouTube upload host.');
  const response = await fetch(withQuery(upload), { method: 'PUT', body: bytes, redirect: 'error', signal: AbortSignal.timeout(55000),
    headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(bytes.length) } });
  if (!response.ok) throw new Error('YouTube did not confirm the video upload.');
  return posted((await response.json()).id);
}

export async function advancePublish(platform, id, token, reference, directInstagram = false) {
  if (platform === 'tiktok') {
    const { value } = await call(tikTokApi() + '/post/publish/status/fetch/', {
      token, json: { publish_id: reference },
    });
    if (value.data?.status === 'PUBLISH_COMPLETE') return posted(value.data.publicaly_available_post_id?.[0] ?? reference);
    if (value.data?.status === 'SEND_TO_USER_INBOX') return { stage: 'inbox', remote_id: reference };
    if (value.data?.status === 'FAILED') return { stage: 'failed', error_message: 'TikTok reported that the post failed.' };
    return processing(reference);
  }
  const isInstagram = platform === 'instagram';
  const graph = isInstagram ? instagramApi(directInstagram) : threadsApi();
  const { value } = await call(graph + '/' + encodeURIComponent(reference), {
    token, params: { fields: isInstagram ? 'status_code' : 'status' },
  });
  const status = value.status_code ?? value.status;
  if (status === 'ERROR' || status === 'EXPIRED') return { stage: 'failed', error_message: 'The provider could not process the media.' };
  if (status === 'PUBLISHED') return { stage: 'unknown', error_message: 'The provider reports that this post was published. Check the live feed for the result.' };
  if (status !== 'FINISHED') return processing(reference);
  const result = await call(graph + '/' + encodeURIComponent(id) + (isInstagram ? '/media_publish' : '/threads_publish'), {
    token, form: { creation_id: reference },
  });
  return posted(result.value.id);
}
