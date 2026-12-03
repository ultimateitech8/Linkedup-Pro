'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';
import { Award, BriefcaseBusiness, ChevronLeft, ChevronRight, Download, FileText, Link2 } from 'lucide-react';
import type { Action, Post } from './data';
import { companyJobHref } from './public-data';
import { YouTubeVideo } from './youtube-video';

export function FeedText({ text }: { text: string }) {
  function hashtags(value: string, key: string) {
    const parts = value.split(/(#[\p{L}\p{N}_-]{1,50})/u);
    return parts.map((part, index) => index % 2
      ? <Link className="feed-hashtag" key={`${key}-${index}`} href={`/feed?q=${encodeURIComponent(part)}`}>{part}</Link>
      : <Fragment key={`${key}-${index}`}>{part}</Fragment>);
  }
  const parts = text.split(/(\*\*[\s\S]+?\*\*)/g);
  return <p className="post-body">{parts.map((value, index) => value.startsWith('**') && value.endsWith('**')
    ? <strong key={index}>{hashtags(value.slice(2, -2), `bold-${index}`)}</strong>
    : <Fragment key={index}>{hashtags(value, `text-${index}`)}</Fragment>)}</p>;
}

function PostPoll({ post, action }: { post: Post; action: Action }) {
  const [busy, setBusy] = useState(false);
  const poll = post.poll!;
  const total = poll.counts?.reduce((count, value) => count + value, 0) ?? 0;
  const closed = poll.closed || Date.parse(poll.closesAt) <= Date.now();
  return <section className="feed-poll" aria-label="Poll">
    <h3>{poll.question}</h3>
    <div className="feed-poll-options">{poll.options.map((option, index) => {
      const percent = total ? Math.round((poll.counts?.[index] ?? 0) * 100 / total) : 0;
      return <button key={option} className="feed-poll-option" disabled={busy || closed || post.canParticipate === false}
        aria-pressed={poll.choice === index} onClick={async () => {
          setBusy(true);
          try { await action(`feed/posts/${post.id}/vote`, { choice: index }, 'Vote saved'); }
          finally { setBusy(false); }
        }}>
        {poll.counts && <span className="feed-poll-meter" style={{ width: `${percent}%` }} aria-hidden="true" />}
        <strong>{option}</strong>{poll.counts && <span>{percent}%</span>}
      </button>;
    })}</div>
    <p className="muted">{poll.counts && `${total} ${total === 1 ? 'vote' : 'votes'} · `}
      {closed ? 'Poll closed' : `Closes ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(poll.closesAt))}`}</p>
  </section>;
}

function PostAssets({ post }: { post: Post }) {
  const [selected, setSelected] = useState(0);
  const files = post.attachments ?? [];
  if (!files.length) return null;
  const index = Math.min(selected, files.length - 1);
  const file = files[index];
  const href = `/api/posts/${post.id}/attachments/${file.id}`;
  if (file.mime === 'application/pdf') return <a className="feed-document" href={href} download>
    <FileText size={26} aria-hidden="true" /><span><strong>{file.filename}</strong><small>PDF document</small></span><Download size={18} aria-hidden="true" />
  </a>;
  return <div className="feed-photos">
    <img className="post-image" src={href} alt={file.alt || `Post photo ${index + 1}`} loading="lazy" />
    {files.length > 1 && <div className="feed-carousel-actions">
      <button type="button" className="icon-btn" aria-label="Previous photo" disabled={index === 0} onClick={() => setSelected(index - 1)}><ChevronLeft size={19} /></button>
      <span role="status">Photo {index + 1} of {files.length}</span>
      <button type="button" className="icon-btn" aria-label="Next photo" disabled={index === files.length - 1} onClick={() => setSelected(index + 1)}><ChevronRight size={19} /></button>
    </div>}
  </div>;
}

export function FeedPostMedia({ post, action, openJob }: {
  post: Post; action: Action; openJob?: (id: number) => void;
}) {
  return <>
    {post.poll && <PostPoll post={post} action={action} />}
    <PostAssets post={post} />
    {post.video && <div className="learning-video feed-video"><YouTubeVideo url={post.video} title="Video shared in this post" /></div>}
    {post.sharedJob && <div className="feed-shared-job">
      <BriefcaseBusiness size={23} aria-hidden="true" /><div><strong>{post.sharedJob.title}</strong><p className="muted">{post.sharedJob.company}</p></div>
      {post.sharedJob.closed ? <span className="muted">Job closed</span> : post.company ?
        <Link className="text-link" prefetch={false} href={companyJobHref(post.sharedJob.id,{source:'update',itemId:post.id})}>View job</Link> :
        openJob && <button className="text-link" onClick={() => openJob(post.sharedJob!.id)}>View job</button>}
    </div>}
    {post.link && <a className="feed-post-link text-link" href={post.link} target="_blank" rel="noopener noreferrer"><Link2 size={16} />{post.link}</a>}
  </>;
}

export function FeedContent({ post, action, openJob, showPerson }: {
  post: Post; action: Action; openJob?: (id: number) => void; showPerson: (id: string) => void;
}) {
  return <>
    {post.celebration && <p className="feed-celebration"><Award size={18} aria-hidden="true" />{post.celebration}</p>}
    {post.body && <FeedText text={post.body} />}
    {Boolean(post.mentionedMembers?.length || post.mentionedCompanies?.length) && <div className="feed-mentions" aria-label="Mentions">
      {post.mentionedMembers?.map((person) => <button className="text-link" key={person.id} onClick={() => showPerson(person.id)}>@{person.name}</button>)}
      {post.mentionedCompanies?.map((company) => <Link className="text-link" key={company.id} href={`/companies/${company.id}`}>@{company.name}</Link>)}
    </div>}
    <FeedPostMedia post={post} action={action} openJob={openJob} />
  </>;
}
