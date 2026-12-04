'use client';

import { useEffect, useRef, useState } from 'react';
import { useApiResource } from './api-resource';

export function SampleLessonVideo({ asset,seconds,track,endpoint,onTime,seek,autoPlay }: {
  asset:string; seconds:number; track:boolean; endpoint?:string; onTime?:(seconds:number)=>void; seek?:{ seconds:number };
  autoPlay?:boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const saved = useRef(seconds);
  const initial = useRef(seconds);
  useEffect(() => {
    if (seek && video.current) video.current.currentTime=seek.seconds;
  },[seek]);
  useEffect(() => {
    const element = video.current;
    if (!element || !track || !endpoint) return;
    const positionUrl = endpoint;
    function save() {
      if (!element) return;
      const time = Math.floor(element.currentTime);
      if (saved.current===time) return;
      saved.current=time;
      void fetch(positionUrl,{ method:'PUT',headers:{ 'Content-Type':'application/json' },body:JSON.stringify({ seconds:time }),
        keepalive:true }).catch(() => {});
    }
    element.addEventListener('pause',save);
    window.addEventListener('pagehide',save);
    const timer = window.setInterval(save,10000);
    return () => {
      save();
      element.removeEventListener('pause',save);
      window.removeEventListener('pagehide',save);
      window.clearInterval(timer);
    };
  },[endpoint,track]);
  return <div className="learning-video"><video ref={video} controls playsInline autoPlay={autoPlay} preload="metadata"
    src={'/learning/'+asset+'.mp4'} onLoadedMetadata={(event) => {
      if (initial.current) event.currentTarget.currentTime=Math.min(initial.current,event.currentTarget.duration);
    }} onTimeUpdate={onTime ? (event) => onTime(Math.floor(event.currentTarget.currentTime)) : undefined}>
    <track kind="captions" srcLang="en" label="English" src={'/learning/'+asset+'.vtt'} />
  </video></div>;
}

type YouTubePlayer = { getCurrentTime():number; seekTo(seconds:number, allowSeekAhead:boolean):void };
type StreamPlayer = {
  currentTime:number; addEventListener(event:string,cb:() => void):void; removeEventListener(event:string,cb:() => void):void;
};
type PlayerWindow = Window & {
  YT?:{ ready?: (cb:() => void) => void; Player?:new (frame:HTMLIFrameElement, options:{ events:{ onReady:(event:{ target:YouTubePlayer })=>void } })=>YouTubePlayer };
  Stream?:(element:HTMLIFrameElement) => StreamPlayer;
};
const sdkUrls = { youtube:'https://www.youtube.com/iframe_api', stream:'https://embed.cloudflarestream.com/embed/sdk.latest.js' } as const;
const scripts = new Map<string,Promise<void>>();

function loadSdk(kind: keyof typeof sdkUrls) {
  const existing = scripts.get(kind);
  if (existing) return existing;
  const win = window as PlayerWindow;
  const pending = new Promise<void>((resolve,reject) => {
    const ready = () => {
      if (kind==='stream' ? Boolean(win.Stream) : Boolean(win.YT?.Player)) resolve();
      else if (kind==='youtube' && win.YT?.ready) win.YT.ready(resolve);
      else reject(new Error('Playback controls unavailable.'));
    };
    if (kind==='stream' ? win.Stream : win.YT?.Player) { ready(); return; }
    const script = document.createElement('script');
    script.src = sdkUrls[kind];
    script.async = true;
    script.onload = ready;
    script.onerror = () => { script.remove(); reject(new Error('Playback controls unavailable.')); };
    document.head.append(script);
  });
  scripts.set(kind,pending);
  void pending.catch(() => scripts.delete(kind));
  return pending;
}

export function LearningPlayer({ course, lesson, title, video, protectedVideo, seconds, track, onTime, seek }: {
  course:number; lesson:number; title:string; video?:string; protectedVideo?:boolean; seconds:number; track:boolean;
  onTime?:(seconds:number) => void; seek?:{ seconds:number };
}) {
  const [origin,setOrigin] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const current = useRef(seconds);
  const start = useRef(seconds);
  const handler = useRef(onTime);
  const requestedSeek = useRef<{ seconds:number } | undefined>(undefined);
  const jump = useRef<((seconds:number)=>void) | undefined>(undefined);
  const endpoint = `/api/learning/courses/${course}/lessons/${lesson}/position`;
  const playback = useApiResource<{ url:string; expiresAt:number }>(
    protectedVideo ? `learning/courses/${course}/lessons/${lesson}/playback` : null);
  const videoId = video && /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(video)?.[1];
  const url = playback.snapshot && 'data' in playback.snapshot ? playback.snapshot.data.url :
    videoId && origin ? `https://www.youtube-nocookie.com/embed/${videoId}?enablejsapi=1&origin=${encodeURIComponent(origin)}&start=${start.current}` : undefined;

  useEffect(() => { setOrigin(window.location.origin); },[]);
  useEffect(() => { handler.current = onTime; },[onTime]);
  useEffect(() => {
    if (seek && jump.current) jump.current(seek.seconds);
    else requestedSeek.current = seek;
  },[seek]);
  const expiresAt = playback.snapshot && 'data' in playback.snapshot ? playback.snapshot.data.expiresAt : undefined;
  const refreshPlayback = useRef(playback.refresh);
  useEffect(() => {
    if (!expiresAt) return;
    const refresh = window.setTimeout(() => refreshPlayback.current(),Math.max(1000,expiresAt*1000-Date.now()-60000));
    return () => window.clearTimeout(refresh);
  },[expiresAt]);

  useEffect(() => {
    const iframe = frame.current;
    if (!iframe || !url) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    let lastSaved = current.current;
    const win = window as PlayerWindow;
    const kind = protectedVideo ? 'stream' : 'youtube';
    function save() {
      const elapsed = current.current;
      if (!track || elapsed===lastSaved) return;
      lastSaved = elapsed;
      void fetch(endpoint,{ method:'PUT',headers:{ 'Content-Type':'application/json' },
        body:JSON.stringify({ seconds:elapsed }),keepalive:true }).catch(() => {});
    }
    function update(value:number) {
      if (!Number.isFinite(value)) return;
      current.current = Math.max(0,Math.min(14400,Math.floor(value)));
      handler.current?.(current.current);
    }
    const timer = window.setInterval(save,10000);
    window.addEventListener('pagehide',save);
    if (track) void loadSdk(kind).then(() => {
      if (cancelled) return;
      if (kind==='stream' && win.Stream) {
        const player = win.Stream(iframe);
        let restored = false;
        const initialPosition = current.current;
        const read = () => update(player.currentTime);
        const restore = () => {
          if (restored) return;
          restored = true;
          const position = requestedSeek.current?.seconds ?? initialPosition;
          if (position > 0) player.currentTime = position;
          requestedSeek.current = undefined;
        };
        jump.current = (value) => { restored=true; player.currentTime = value; update(value); };
        player.addEventListener('loadedmetadata',restore);
        player.addEventListener('canplay',restore);
        player.addEventListener('timeupdate',read);
        player.addEventListener('pause',save);
        dispose = () => {
          player.removeEventListener('loadedmetadata',restore);
          player.removeEventListener('canplay',restore);
          player.removeEventListener('timeupdate',read);
          player.removeEventListener('pause',save);
        };
      } else if (win.YT?.Player) {
        new win.YT.Player(iframe,{ events:{ onReady:({ target }) => {
          if (cancelled) return;
          let started = current.current===0;
          jump.current = (value) => { started=true; target.seekTo(value,true); update(value); };
          if (requestedSeek.current) {
            jump.current(requestedSeek.current.seconds);
            requestedSeek.current = undefined;
          }
          const sample = window.setInterval(() => {
            const now = target.getCurrentTime();
            if (now > 0) started=true;
            if (started) update(now);
          },1000);
          dispose = () => window.clearInterval(sample);
        } } });
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
      save();
      window.clearInterval(timer);
      window.removeEventListener('pagehide',save);
      jump.current = undefined;
      dispose?.();
    };
  },[endpoint,protectedVideo,track,url]);

  if (protectedVideo && playback.snapshot && 'error' in playback.snapshot) return <div className="learning-state">
    <p role="alert">{playback.snapshot.error}</p><button className="text-link" onClick={playback.refresh}>Retry video</button>
  </div>;
  if (!url) return <p className="muted" role="status">Loading video…</p>;
  return <div className="learning-video"><iframe ref={frame} src={url} title={title}
    allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen
    sandbox="allow-scripts allow-same-origin allow-presentation" referrerPolicy="strict-origin-when-cross-origin" />
    {video && <a className="text-link" href={video} target="_blank" rel="noreferrer">Open on YouTube</a>}</div>;
}
