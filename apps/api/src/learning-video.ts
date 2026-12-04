import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import './database.js';

const account = process.env.LEARNING_STREAM_ACCOUNT_ID?.trim();
const token = process.env.LEARNING_STREAM_API_TOKEN?.trim();
const host = process.env.LEARNING_STREAM_CUSTOMER_CODE?.trim();
export const streamConfigured = Boolean(account && token && host && /^[a-z0-9]+$/.test(host));

async function streamRequest(video: string, suffix = '', body?: object) {
  if (!streamConfigured) throw new ServiceUnavailableException('Protected video playback has not been configured.');
  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account!)}/stream/${video}${suffix}`, {
      method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(8000)
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) throw new Error('Unavailable video');
    return payload.result;
  } catch {
    throw new ServiceUnavailableException('The hosted video is unavailable. Try again shortly.');
  }
}

export async function validateStreamVideo(video: string) {
  const details = await streamRequest(video);
  if (!details?.requireSignedURLs || !details.readyToStream) {
    throw new BadRequestException('Choose a ready Cloudflare Stream video that requires signed playback.');
  }
}

export async function signedPlayback(video: string) {
  await validateStreamVideo(video);
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const result = await streamRequest(video,'/token',{ exp: expiresAt, downloadable: false });
  if (!result?.token || !/^[A-Za-z0-9_.-]+$/.test(result.token)) throw new ServiceUnavailableException('Video playback is temporarily unavailable.');
  return { url: `https://customer-${host}.cloudflarestream.com/${result.token}/iframe`, expiresAt };
}
