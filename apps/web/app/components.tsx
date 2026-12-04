'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import {
  BadgeCheck, Bell, Bookmark, BriefcaseBusiness, Building2, CalendarDays, ChartNoAxesCombined, Check, ChevronDown, ChevronRight, Download, Ellipsis, ExternalLink,
  EyeOff, FileText, Flag, Flame, FolderOpen, Gamepad2, Gem, Globe2, GraduationCap, House, ImagePlus, Info, Link2, Mail, MapPin, Megaphone, MessageCircle, Newspaper, Pencil, Repeat2, Search, Send, Settings, Share2, ShieldCheck, Smile, ThumbsUp, Trash2, TrendingUp, UserRound,
  Sparkles, Store, Target, UserRoundPlus, UsersRound, Wrench, X
} from 'lucide-react';
import { ago, api, companyImagePath, day, type Action, type CompanyBrand, type Dashboard, type Job, type Person, type Post, type PostCollaborator, type Project, type ReactionKind, type Resume, type View } from './data';
import { serviceRequestHref } from './service-data';
import { usePostImpression } from './analytics-events';
import { useApiResource } from './api-resource';
import { FeedContent, FeedPostMedia, FeedText } from './feed-content';
import { companyJobHref, jobPageHref, signInHref, type CompanyJobAttribution, type JobPageSource } from './public-data';

export const workspaceLinks = [
  { id: 'home', label: 'Home feed', Icon: House },
  { id: 'network', label: 'My network', Icon: UsersRound },
  { id: 'jobs', label: 'Jobs', Icon: BriefcaseBusiness },
  { id: 'companies', label: 'Companies', Icon: Building2 },
  { id: 'groups', label: 'Groups', Icon: Globe2 },
  { id: 'events', label: 'Events', Icon: CalendarDays },
  { id: 'publications', label: 'Articles', Icon: FileText },
  { id: 'learning', label: 'Learning', Icon: GraduationCap },
  { id: 'services', label: 'Services', Icon: Store },
  { id: 'sales', label: 'Sales', Icon: Target },
  { id: 'advertising', label: 'Campaigns', Icon: Megaphone },
  { id: 'analytics', label: 'Analytics', Icon: ChartNoAxesCombined },
  { id: 'ai', label: 'AI Assistant', Icon: Sparkles },
  { id: 'billing', label: 'Premium', Icon: Gem },
  { id: 'games', label: 'Daily Games', Icon: Gamepad2 },
  { id: 'messages', label: 'Messages', Icon: MessageCircle },
  { id: 'saved', label: 'Saved', Icon: Bookmark },
] as const;

export const memberLinks = [
  { id: 'profile', label: 'My profile', Icon: UserRound },
  { id: 'settings', label: 'Settings', Icon: Settings },
  { id: 'moderation', label: 'Moderation', Icon: ShieldCheck },
  { id: 'admin', label: 'Administration', Icon: Wrench }
] as const;
export const links = [...workspaceLinks, ...memberLinks];

export function Brand() {
  return <span className="brand"><span className="brand-mark"><Link2 size={22} strokeWidth={2.6} /></span>
    <span>linkedup<span className="brand-period">.</span></span><span className="brand-pro">PRO</span></span>;
}

export function Avatar({ person, size = 40 }: { person: Pick<Person, 'name' | 'image'>; size?: number }) {
  const initials = person.name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  return <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * .34) }}>
    {person.image ? <img src={person.image} alt="" /> : initials}
  </span>;
}

export function ProfilePreview({ person, children, action, onFollow, initiallyFollowing, disabled = false, className = '',
  profileHref, onOpenProfile }: {
  person: Pick<Person, 'id' | 'name' | 'image' | 'headline' | 'location' | 'connection' | 'following'> & Partial<Pick<Person, 'about' | 'skills'>>;
  children: ReactNode; action?: Action; onFollow?: (active: boolean) => Promise<boolean>; initiallyFollowing?: boolean;
  disabled?: boolean; className?: string; profileHref?: string; onOpenProfile?: () => void;
}) {
  const [following, setFollowing] = useState(initiallyFollowing ?? person.following ?? false);
  const [followBusy, setFollowBusy] = useState(false);
  useEffect(() => setFollowing(initiallyFollowing ?? person.following ?? false),[initiallyFollowing,person.following]);
  const skills = Array.isArray(person.skills) ? person.skills : [];
  const relationship = person.connection === 'connected' ? 'Connected' : person.connection === 'received' ? 'Connection request received' :
    person.connection === 'sent' ? 'Connection request sent' : 'LinkedUp member';
  return <span className={`profile-preview-anchor ${className}`.trim()}>
    {children}
    {!disabled && <span className="profile-preview-card">
      <Link href={profileHref ?? `/members/${encodeURIComponent(person.id)}`} prefetch={false} onNavigate={onOpenProfile}
        className="profile-preview-link" aria-label={`View ${person.name}’s profile`}>
        <span className="profile-preview-identity"><Avatar person={person} size={62} /><span><strong>{person.name}</strong>
          <small>{relationship}</small></span></span>
        <span className="profile-preview-headline">{person.headline || 'LinkedUp member'}</span>
        {person.about && <span className="profile-preview-about">{person.about}</span>}
        {skills.length > 0 && <span className="profile-preview-skills">{skills.slice(0,3).map((skill) => <span key={skill}>{skill}</span>)}</span>}
        <span className="profile-preview-meta">
          {person.location && <span className="profile-preview-location"><MapPin size={15} /> {person.location}</span>}
          <span>{person.connection === 'connected' ? '1st-degree connection' : 'Professional profile'}</span>
        </span>
      </Link>
      {(action || onFollow) && <button type="button" className="profile-preview-follow" aria-pressed={following} disabled={followBusy}
        onClick={async (event) => {
          event.preventDefault(); event.stopPropagation();
          if (followBusy) return;
          const next = !following;
          setFollowBusy(true);
          try {
            const saved = onFollow ? await onFollow(next) : await action?.(`members/${person.id}/follow`,{ active: next });
            if (saved) setFollowing(next);
          } finally { setFollowBusy(false); }
        }}>{following ? <><Check size={17} /> Following</> : <><UserRoundPlus size={18} /> Follow</>}</button>}
    </span>}
  </span>;
}

export function BrandAvatar({ brand, size = 40 }: { brand: CompanyBrand; size?: number }) {
  return <span aria-hidden="true" className="brand-avatar" style={{ width: size, height: size, fontSize: Math.round(size * .41) }}>
    {brand.hasLogo ? <img src={companyImagePath(brand, 'logo')} alt="" /> : Array.from(brand.name)[0]?.toUpperCase()}
  </span>;
}

function CollaborationAvatar({ collaborator, size = 31 }: { collaborator: PostCollaborator; size?: number }) {
  return collaborator.kind === 'company' && collaborator.companyId
    ? <BrandAvatar brand={{ id: collaborator.companyId, name: collaborator.name, hasLogo: collaborator.hasLogo,
      updatedAt: collaborator.updatedAt ?? '' }} size={size} />
    : <Avatar person={{ name: collaborator.name, image: collaborator.image }} size={size} />;
}

export function Dialog({ title, children, close, error, className = '', initialFocus }: {
  title: string; children: ReactNode; close: () => void; error?: string; className?: string; initialFocus?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    initialFocus?.current?.focus();
  }, [initialFocus]);
  return <dialog ref={ref} className={`dialog ${className}`} aria-labelledby="dialog-title" onCancel={(event) => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault(); close();
  }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="dialog-inner">
      <div className="dialog-heading"><h2 id="dialog-title">{title}</h2><button className="icon-btn" type="button" aria-label="Close" onClick={close}><X size={21} /></button></div>
      {error && <p className="dialog-error" role="alert">{error}</p>}
      {children}
    </div>
  </dialog>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="card empty"><div className="empty-icon"><FolderOpen size={23} /></div><h3>{title}</h3>{children && <p>{children}</p>}</div>;
}

export function Company({ job, size = 'normal' }: { job: Pick<Job, 'company' | 'color'>; size?: 'normal' | 'large' }) {
  return <span aria-hidden="true" className={`company ${job.color} ${size}`}>
    {job.company === 'Forma' ? <span className="forma-mark">◆</span> : job.company === 'Studio North' ? <span className="north-mark">✳</span> : job.company.slice(0, 1).toUpperCase()}
  </span>;
}

export function PersonAction({ person, action }: { person: Person; action: Action }) {
  const current = person.connection;
  if (current === 'connected') return <span className="status green"><Check size={15} /> Connected</span>;
  return <button className={current === 'none' ? 'person-connect' : 'button compact secondary'} type="button"
    aria-label={current === 'none' ? `Connect with ${person.name}` : undefined}
    onClick={() => action(`connections/${person.id}`, { action: current === 'received' ? 'accept' : current === 'none' ? 'request' : 'remove' },
      current === 'received' ? 'Connection accepted' : current === 'none' ? 'Request sent' : 'Request withdrawn')}>
    {current === 'received' ? 'Accept' : current === 'sent' ? 'Withdraw request' : <UserRoundPlus size={19} />}
  </button>;
}

const postReactions: { id: ReactionKind; label: string; emoji: string }[] = [
  { id: 'like', label: 'Like', emoji: '👍' },
  { id: 'celebrate', label: 'Celebrate', emoji: '👏' },
  { id: 'support', label: 'Support', emoji: '🤝' },
  { id: 'love', label: 'Love', emoji: '❤️' },
  { id: 'insightful', label: 'Insightful', emoji: '💡' },
  { id: 'funny', label: 'Funny', emoji: '😄' }
];
const commentEmojis = ['😀','😂','🥰','😊','👏','👍','🎉','🔥','✨','💜','💡','🤝'];
type PostReactionMember = Pick<Person,'id' | 'name' | 'image' | 'headline'> & { kind: ReactionKind };

function CommentMediaPreview({ file, remove }: { file: File; remove: () => void }) {
  const [source, setSource] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <div className="comment-media-preview">{source && <img src={source} alt="Comment media preview" />}
    <span>{file.name}</span><button type="button" className="icon-btn" aria-label="Remove comment media" onClick={remove}><X size={15} /></button></div>;
}

function EditFeedPost({ post, action, close }: { post: Post; action: Action; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <Dialog title="Edit post" close={close} error={error}>
    <form className="field-form" onSubmit={async (event) => {
      event.preventDefault();
      if (busy) return;
      setBusy(true); setError('');
      try {
        if (await action(`posts/${post.id}`, Object.fromEntries(new FormData(event.currentTarget)), 'Post updated', 'PATCH')) close();
        else setError('The post couldn’t be saved. Check the text and try again.');
      } finally { setBusy(false); }
    }}>
      <label>Post<textarea aria-label="Post" name="body" rows={5} defaultValue={post.body} maxLength={3000}
        required={!post.image && !post.attachments?.length && !post.poll && !post.video && !post.link && !post.celebration && !post.sharedJob} /></label>
      <label>Audience<select name="audience" defaultValue={post.audience ?? 'members'}><option value="members">All members</option>
        <option value="connections">Connections only</option></select></label>
      <div className="dialog-footer"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>Save changes</button></div>
    </form>
  </Dialog>;
}

export function FeedPost({ post, dashboard, action, showPerson, showReport, hideDiscussion, showContext, openJob, trackAnalytics = false, companyManagement = true }: {
  post: Post; dashboard: Dashboard; action: Action; showPerson: (id: string) => void;
  showReport: (id: number) => void; hideDiscussion?: (id: number) => void; showContext?: boolean; trackAnalytics?: boolean; openJob?: (id: number) => void;
  companyManagement?: boolean;
}) {
  const router = useRouter();
  const [comments, setComments] = useState(false);
  const [body, setBody] = useState('');
  const [commentMedia, setCommentMedia] = useState<File>();
  const [commentError, setCommentError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reactionDismissed, setReactionDismissed] = useState(false);
  const [repostThoughts, setRepostThoughts] = useState<string | null>(null);
  const [repostBusy, setRepostBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const [copyFallback, setCopyFallback] = useState('');
  const [shareQuery, setShareQuery] = useState('');
  const [shareBusy, setShareBusy] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const canParticipate = post.canParticipate !== false;
  const canComment = post.canComment ?? canParticipate;
  const impression = usePostImpression(post.id, dashboard.me.id, trackAnalytics && post.author.id !== dashboard.me.id && !post.canManageCompany);
  const canManageCompany = post.company && post.canManageCompany;
  const canDelete = post.company ? canManageCompany && companyManagement : post.author.id === dashboard.me.id;
  const collaborators = post.collaborators ?? [];
  const personal = !post.company && !post.groupId && !post.eventId;
  const companyId = post.company?.id;
  const commentInput = useRef<HTMLInputElement>(null);
  const commentMediaInput = useRef<HTMLInputElement>(null);
  const commentGifInput = useRef<HTMLInputElement>(null);
  const focusReactionMenu = useRef<HTMLDetailsElement>(null);
  const repostMenu = useRef<HTMLDetailsElement>(null);
  const shareMenu = useRef<HTMLDetailsElement>(null);
  const focusShareMenu = useRef<HTMLDetailsElement>(null);
  const selectedReaction = postReactions.find((item) => item.id === post.reaction);
  const reactionCounts = post.reactionCounts ?? (post.likes ? { like: post.likes } : {});
  const visibleReactions = postReactions.filter((item) => reactionCounts[item.id])
    .sort((left, right) => (reactionCounts[right.id] ?? 0) - (reactionCounts[left.id] ?? 0)).slice(0, 3);
  const { snapshot: reactionMembers } = useApiResource<PostReactionMember[]>(reactionsOpen ? `posts/${post.id}/reactions` : null,post.likes);
  const shareContacts = dashboard.people.filter((person) => person.connection === 'connected' &&
    (!shareQuery.trim() || `${person.name} ${person.headline}`.toLowerCase().includes(shareQuery.trim().toLowerCase())));
  const hasFocusPreview = Boolean(post.image || post.attachments?.some((file) => file.mime.startsWith('image/')));
  useEffect(() => {
    if (!focused) return;
    const dismiss = (event: PointerEvent) => {
      const menu = focusReactionMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.removeAttribute('open');
    };
    document.addEventListener('pointerdown',dismiss);
    return () => document.removeEventListener('pointerdown',dismiss);
  }, [focused]);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      for (const menu of [repostMenu.current,shareMenu.current,focusShareMenu.current]) {
        if (menu?.open && !menu.contains(event.target)) menu.removeAttribute('open');
      }
    };
    document.addEventListener('pointerdown',dismiss);
    return () => document.removeEventListener('pointerdown',dismiss);
  }, []);
  async function comment(event: FormEvent) {
    event.preventDefault();
    if (!body.trim() && !commentMedia) return;
    setBusy(true);
    setCommentError('');
    const payload = new FormData();
    payload.set('body',body);
    if (commentMedia) payload.set('media',commentMedia);
    if (await action(`posts/${post.id}/comment`,payload)) {
      setBody(''); setCommentMedia(undefined);
      if (commentMediaInput.current) commentMediaInput.current.value='';
      if (commentGifInput.current) commentGifInput.current.value='';
    }
    setBusy(false);
  }
  function chooseCommentMedia(file?: File, gifOnly = false) {
    if (!file) return;
    const types = gifOnly ? ['image/gif'] : ['image/jpeg','image/png','image/webp'];
    if (!types.includes(file.type) || file.size > 5 * 1024 * 1024) {
      setCommentError(gifOnly ? 'Choose a GIF up to 5 MB.' : 'Choose a JPG, PNG, or WebP image up to 5 MB.');
      return;
    }
    setCommentError(''); setCommentMedia(file);
  }
  function insertCommentEmoji(emoji: string) {
    const field = commentInput.current;
    const start = field?.selectionStart ?? body.length;
    const end = field?.selectionEnd ?? start;
    setBody((body.slice(0,start)+emoji+body.slice(end)).slice(0,1000));
    requestAnimationFrame(() => { field?.focus(); field?.setSelectionRange(start+emoji.length,start+emoji.length); });
  }
  function postUrl() {
    return new URL(signInHref('/feed?post=' + post.id), window.location.origin).href;
  }
  async function copyPostLink() {
    const url = postUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus('Post link copied.');
      setCopyFallback('');
      setShareCopied(true);
    } catch {
      setCopyStatus('Select the post link to copy it.');
      setCopyFallback(url);
    }
  }
  function closeShareMenus() {
    document.querySelectorAll<HTMLDetailsElement>(`#post-${post.id} .post-share-control, #post-${post.id} .post-focus-share-control`)
      .forEach((menu) => menu.removeAttribute('open'));
  }
  function shareExternally(destination: 'whatsapp' | 'facebook' | 'x' | 'email') {
    const url = postUrl();
    const text = `${post.author.name} shared a post on LinkedUp`;
    const links = {
      whatsapp: `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
      x: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
      email: `mailto:?subject=${encodeURIComponent('LinkedUp post')}&body=${encodeURIComponent(`${text}\n\n${url}`)}`
    };
    closeShareMenus();
    if (destination === 'email') window.location.href = links.email;
    else window.open(links[destination], '_blank', 'noopener,noreferrer');
  }
  function shareFooter() {
    return <div className="post-share-footer">
      <strong className="post-share-via-title">Share outside LinkedUp</strong>
      <div className="post-share-options">
        <button type="button" className="post-copy-link" onClick={() => void copyPostLink()}>
          <span className="post-share-app-icon copy"><Link2 size={19} /></span>
          <span><strong>Copy link</strong><small>{shareCopied ? 'Copied' : 'Copy post URL'}</small></span>
        </button>
        <div className="post-share-apps" aria-label="Share using another app">
        <button type="button" className="post-share-app whatsapp" aria-label="Share on WhatsApp" title="WhatsApp"
          onClick={() => shareExternally('whatsapp')}><span className="post-share-app-icon"><MessageCircle size={19} /></span><span>WhatsApp</span></button>
        <button type="button" className="post-share-app facebook" aria-label="Share on Facebook" title="Facebook"
          onClick={() => shareExternally('facebook')}><span className="post-share-app-icon brand-letter">f</span><span>Facebook</span></button>
        <button type="button" className="post-share-app x-app" aria-label="Share on X" title="X"
          onClick={() => shareExternally('x')}><span className="post-share-app-icon brand-letter">𝕏</span><span>X</span></button>
        <button type="button" className="post-share-app email" aria-label="Share by email" title="Email"
          onClick={() => shareExternally('email')}><span className="post-share-app-icon"><Mail size={18} /></span><span>Email</span></button>
        </div>
      </div>
    </div>;
  }
  async function shareWithContact(person: Person) {
    if (shareBusy) return;
    setShareBusy(person.id);
    try {
      const sent = await action(`messages/${person.id}`, { body: `Shared a LinkedUp post with you:\n${postUrl()}` }, `Post sent to ${person.name}`);
      if (sent) {
        closeShareMenus();
        setShareQuery('');
      }
    } finally { setShareBusy(null); }
  }
  function commentComposer() {
    if (!canComment) return null;
    return <form className="comment-form" onSubmit={comment}><Avatar person={dashboard.me} size={32} />
      <div className="comment-composer">
        {commentMedia && <CommentMediaPreview file={commentMedia} remove={() => setCommentMedia(undefined)} />}
        {commentError && <p className="form-error" role="alert">{commentError}</p>}
        <div className="comment-write"><input ref={commentInput} aria-label="Write a comment" placeholder="Write a comment…" maxLength={1000}
          value={body} onChange={(event) => setBody(event.target.value)} />
          <button className="icon-btn accent-icon" aria-label="Post comment" disabled={(!body.trim() && !commentMedia) || busy}><Send size={17} /></button></div>
        <div className="comment-tools">
          <details className="post-menu comment-emojis"><summary className="icon-btn" aria-label="Add emoji"><Smile size={17} /></summary>
            <div className="menu-panel comment-emoji-menu">{commentEmojis.map((emoji) => <button type="button" key={emoji}
              aria-label={`Insert ${emoji}`} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); insertCommentEmoji(emoji); }}>{emoji}</button>)}</div>
          </details>
          <input ref={commentGifInput} className="sr-only" type="file" accept="image/gif" aria-label="Add GIF"
            onChange={(event) => chooseCommentMedia(event.target.files?.[0],true)} />
          <button type="button" className="comment-tool" aria-label="Add GIF" title="Add GIF" onClick={() => commentGifInput.current?.click()}><span>GIF</span></button>
          <input ref={commentMediaInput} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Add media"
            onChange={(event) => chooseCommentMedia(event.target.files?.[0])} />
          <button type="button" className="comment-tool" aria-label="Add media" title="Add media" onClick={() => commentMediaInput.current?.click()}><ImagePlus size={18} /></button>
        </div>
      </div>
    </form>;
  }
  function commentList() {
    return post.comments.length ? post.comments.map((item) => <div className="comment" key={item.id}><Avatar person={item} size={31} />
      <div><strong>{item.name}</strong>{item.body && <p>{item.body}</p>}
        {item.hasMedia && <img className="comment-media" src={`/api/comments/${item.id}/media`}
          alt={item.mediaType === 'image/gif' ? 'GIF comment' : 'Comment media'} loading="lazy" />}</div></div>)
      : <p className="post-focus-no-comments">No comments yet.</p>;
  }
  return <article className={`card feed-post${hasFocusPreview ? ' has-focusable-image' : ''}`} id={`post-${post.id}`} ref={impression} onClick={(event) => {
    if (!hasFocusPreview) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.closest('img.post-image')) return;
    if (window.getSelection()?.toString()) return;
    setFocused(true);
  }}>
    {post.repostedBy && <div className="post-repost-context"><p><Repeat2 size={15} />
      {post.repostedBy.id === dashboard.me.id ? 'You reposted this' : `${post.repostedBy.name} reposted this`}</p>
      {post.repostedBy.thoughts && <p className="post-repost-thoughts">{post.repostedBy.thoughts}</p>}</div>}
    <header className="post-head">
      <div className="post-author-group">
        <ProfilePreview person={post.author} action={action} initiallyFollowing={post.followingAuthor}
          profileHref={post.author.id === dashboard.me.id ? '/profile' : undefined}
          disabled={Boolean(post.company)} className="post-profile-preview">
          <button className="post-person" onClick={(event) => {
            const target = event.target;
            if (event.detail !== 0 && (!(target instanceof Element) || !target.closest('.profile-preview-hotspot'))) return;
            if (post.company) router.push(`/companies/${post.company.id}`);
            else showPerson(post.author.id);
          }}>
            <span className="post-collaboration-avatars profile-preview-hotspot">
              {post.company ? <BrandAvatar brand={post.company} size={46} /> : <Avatar person={post.author} size={46} />}
              {collaborators.slice(0,3).map((collaborator) => <CollaborationAvatar key={collaborator.id} collaborator={collaborator} />)}
              {collaborators.length > 3 && <span className="post-collaboration-more">+{collaborators.length - 3}</span>}
            </span>
            <span className="post-person-copy"><strong className="profile-preview-hotspot">{post.company?.name ?? post.author.name}</strong>
              {collaborators.length > 0 && <span className="collaborative-post-badge"><UsersRound size={13} /> Collaborative Post</span>}
              {collaborators.length > 0 && <small className="post-collaborator-names">with {collaborators.map((item) => item.name).join(', ')}</small>}
              <small>{post.company ? 'Company update' : post.author.headline || 'Linkedup Pro member'}</small></span>
          </button>
        </ProfilePreview>
      </div>
      <span className="post-time">{ago(post.createdAt)}{post.editedAt && ' · Edited'}{post.audience === 'connections' && ' · Connections only'}</span>
      {((post.company && !post.canManageCompany) || (!post.company && post.author.id !== dashboard.me.id)) &&
        <button type="button" className="post-feed-follow"
          aria-pressed={post.company ? post.followsCompany : post.followingAuthor}
          onClick={() => void action(post.company ? `companies/${post.company.id}/follow` : `members/${post.author.id}/follow`,
            { active: post.company ? !post.followsCompany : !post.followingAuthor })}>
          {post.company ? post.followsCompany ? 'Following' : 'Follow' : post.followingAuthor ? 'Following' : 'Follow'}
        </button>}
      <details className="post-menu">
        <summary className="icon-btn" aria-label="Post options"><Ellipsis size={22} /></summary>
        <div className="menu-panel">
          <button onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            void action(`posts/${post.id}/bookmark`, { active: !post.saved });
          }}><Bookmark size={16} fill={post.saved ? 'currentColor' : 'none'} /> {post.saved ? 'Unsave post' : 'Save post'}</button>
          <button onClick={async (event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            const url = new URL(signInHref('/feed?post=' + post.id), window.location.origin).href;
            try { await navigator.clipboard.writeText(url); setCopyStatus('Post link copied.'); setCopyFallback(''); }
            catch { setCopyStatus('Select the post link to copy it.'); setCopyFallback(url); }
          }}><Link2 size={16} /> Copy post link</button>
          {personal && canDelete && <button onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open'); setEditing(true);
          }}><Pencil size={16} /> Edit post</button>}
          {companyId && canManageCompany && companyManagement && <button onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            router.push(`/advertising?new=1&company=${companyId}&post=${post.id}`);
          }}><Megaphone size={16} /> Promote update</button>}
          {!canDelete && !canManageCompany && <button onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            void action(`posts/${post.id}/dismiss`, {}, 'Post hidden from your feed');
          }}><EyeOff size={16} /> Not interested</button>}
          {canDelete ? <button onClick={() => action(`posts/${post.id}`, undefined, 'Post deleted', 'DELETE')}><Trash2 size={16} /> Delete post</button> :
            !canManageCompany && <button onClick={(event) => {
              event.currentTarget.closest('details')?.removeAttribute('open');
              showReport(post.id);
            }}><Flag size={16} /> Report post</button>}
          {(!post.company || companyManagement) && post.collaborationInvites?.map((invitation) => <button key={invitation.id} onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            void action(`collaborations/${invitation.id}`, { action: 'remove' },
              invitation.status === 'pending' ? 'Collaboration invitation withdrawn' : 'Collaborator removed');
          }}><X size={16} /> {invitation.status === 'pending' ? `Withdraw ${invitation.name} invitation` : `Remove ${invitation.name}`}</button>)}
          {hideDiscussion && <button onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            hideDiscussion(post.id);
          }}><EyeOff size={16} /> {post.company ? 'Hide update' : post.groupId ? 'Hide in group' : 'Hide in event'}</button>}
        </div>
      </details>
    </header>
    {showContext && post.groupId && <Link className="text-link post-group" href={`/groups/${post.groupId}`}>{post.groupName}</Link>}
    {showContext && post.eventId && <Link className="text-link post-group" href={`/events/${post.eventId}`}>{post.eventTitle}</Link>}
    {post.topic && <h3 className="post-topic">{post.topic}</h3>}
    <FeedContent post={post} action={action} openJob={openJob} showPerson={showPerson} />
    {post.image && <img className="post-image" src={post.image} alt="Sunlit shared studio with wooden desks and plants" />}
    {copyStatus && <p className="muted feed-copy-status" role="status">{copyStatus}</p>}
    {copyFallback && <input aria-label="Post link" readOnly value={copyFallback} onFocus={(event) => event.currentTarget.select()} />}
    {editing && <EditFeedPost post={post} action={action} close={() => setEditing(false)} />}
    {post.likes > 0 && <div className="post-stats">
      <button type="button" className="reaction-summary" aria-label="View reactions" onClick={() => setReactionsOpen(true)}>
        <span className="reaction-summary-icons">
          {visibleReactions.map((item) => <span key={item.id} title={item.label}>{item.emoji}</span>)}
        </span>
      </button>
    </div>}
    <div className="post-actions">
      {canParticipate && <div className={`post-reaction-control${reactionDismissed ? ' reaction-dismissed' : ''}`}
        onMouseLeave={() => setReactionDismissed(false)}>
        <div className="post-reaction-picker" role="group" aria-label="React to post">
          {postReactions.map((item) => <button type="button" key={item.id} aria-label={item.label} title={item.label}
            aria-pressed={post.reaction === item.id} onClick={(event) => {
              setReactionDismissed(true); event.currentTarget.blur();
              void action(`posts/${post.id}/like`, { active: true, reaction: item.id });
            }}>
            <span className={`reaction-emoji ${item.id}`}>{item.emoji}</span>
          </button>)}
        </div>
        <button className="post-reaction-button" aria-pressed={Boolean(post.reaction ?? post.liked)}
          onClick={() => { setReactionDismissed(true); void action(`posts/${post.id}/like`, selectedReaction || post.liked
            ? { active: false } : { active: true, reaction: 'like' }); }}>
          {selectedReaction ? <span className="selected-reaction-emoji">{selectedReaction.emoji}</span> : <ThumbsUp size={17} />}
          Like
        </button>
      </div>}
      <button aria-expanded={comments} onClick={() => setComments(!comments)}><MessageCircle size={17} /> {canComment ? 'Comment' : 'View comments'}</button>
      {canParticipate && post.canRepost !== false && <details ref={repostMenu} className="post-repost-control">
        <summary className="post-repost-button" aria-label="Repost options"><Repeat2 size={17} /> Repost</summary>
        <div className="post-repost-menu">
          <button type="button" onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            void action(`posts/${post.id}/repost`, { active: true, thoughts: '' }, 'You reposted this');
          }}><Repeat2 size={17} /><span><strong>Repost instantly</strong><small>Share directly with your network</small></span></button>
          <button type="button" onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            setRepostThoughts(post.repostedBy?.id === dashboard.me.id ? post.repostedBy.thoughts ?? '' : '');
          }}><Pencil size={17} /><span><strong>Repost with your thoughts</strong><small>Add your own message</small></span></button>
          {post.reposted && <button type="button" onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            void action(`posts/${post.id}/repost`, { active: false }, 'Repost removed');
          }}><X size={17} /><span><strong>Remove repost</strong></span></button>}
        </div>
      </details>}
      <details ref={shareMenu} className="post-share-control">
        <summary className="post-share-button" aria-label="Share post"><Share2 size={17} /> Share</summary>
        <div className="post-share-menu">
          <div className="post-share-heading"><strong>Share with your contacts</strong><small>Send directly on LinkedUp</small></div>
          <label className="post-share-search"><Search size={15} /><span className="sr-only">Search contacts</span>
            <input value={shareQuery} onChange={(event) => setShareQuery(event.target.value)} placeholder="Search contacts" maxLength={120} /></label>
          <div className="post-share-contacts">
            {shareContacts.map((person) => <button type="button" key={person.id} disabled={Boolean(shareBusy)}
              onClick={() => void shareWithContact(person)}><Avatar person={person} size={36} />
              <span><strong>{person.name}</strong><small>{person.headline || 'LinkedUp contact'}</small></span>
              <Send size={16} />
            </button>)}
            {!shareContacts.length && <p className="muted">No matching contacts.</p>}
          </div>
          {shareFooter()}
        </div>
      </details>
      <button aria-pressed={post.saved} onClick={() => action(`posts/${post.id}/bookmark`, { active: !post.saved })}>
        <Bookmark size={17} fill={post.saved ? 'currentColor' : 'none'} /> {post.saved ? 'Unsave' : 'Save'}
      </button>
    </div>
    {comments && !focused && <div className="post-comments">
      {canComment && <form className="comment-form" onSubmit={comment}><Avatar person={dashboard.me} size={32} />
        <div className="comment-composer">
          {commentMedia && <CommentMediaPreview file={commentMedia} remove={() => setCommentMedia(undefined)} />}
          {commentError && <p className="form-error" role="alert">{commentError}</p>}
          <div className="comment-write"><input ref={commentInput} aria-label="Write a comment" placeholder="Write a comment…" maxLength={1000}
            value={body} onChange={(event) => setBody(event.target.value)} />
            <button className="icon-btn accent-icon" aria-label="Post comment" disabled={(!body.trim() && !commentMedia) || busy}><Send size={17} /></button></div>
          <div className="comment-tools">
            <details className="post-menu comment-emojis"><summary className="icon-btn" aria-label="Add emoji"><Smile size={17} /></summary>
              <div className="menu-panel comment-emoji-menu">{commentEmojis.map((emoji) => <button type="button" key={emoji}
                aria-label={`Insert ${emoji}`} onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open'); insertCommentEmoji(emoji); }}>{emoji}</button>)}</div>
            </details>
            <input ref={commentGifInput} className="sr-only" type="file" accept="image/gif" aria-label="Add GIF"
              onChange={(event) => chooseCommentMedia(event.target.files?.[0],true)} />
            <button type="button" className="comment-tool" aria-label="Add GIF" title="Add GIF" onClick={() => commentGifInput.current?.click()}><span>GIF</span></button>
            <input ref={commentMediaInput} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Add media"
              onChange={(event) => chooseCommentMedia(event.target.files?.[0])} />
            <button type="button" className="comment-tool" aria-label="Add media" title="Add media" onClick={() => commentMediaInput.current?.click()}><ImagePlus size={18} /></button>
          </div>
        </div>
      </form>}
      {post.comments.map((item) => <div className="comment" key={item.id}><Avatar person={item} size={31} />
        <div><strong>{item.name}</strong>{item.body && <p>{item.body}</p>}
          {item.hasMedia && <img className="comment-media" src={`/api/comments/${item.id}/media`}
            alt={item.mediaType === 'image/gif' ? 'GIF comment' : 'Comment media'} loading="lazy" />}</div></div>)}
    </div>}
    {reactionsOpen && <Dialog title="Reactions" close={() => setReactionsOpen(false)} className="post-reactions-dialog">
      <div className="post-reaction-breakdown" aria-label="Reaction totals">
        {postReactions.filter((item) => reactionCounts[item.id]).map((item) =>
          <span key={item.id} title={item.label}><span className={`reaction-emoji ${item.id}`}>{item.emoji}</span>
            <strong>{reactionCounts[item.id]}</strong></span>)}
      </div>
      <div className="post-reaction-members">
        {!reactionMembers && <p className="muted" role="status">Loading reactions…</p>}
        {reactionMembers && 'error' in reactionMembers && <p className="dialog-error" role="alert">{reactionMembers.error}</p>}
        {reactionMembers && 'data' in reactionMembers && reactionMembers.data.map((member) => {
          const reaction = postReactions.find((item) => item.id === member.kind);
          return <button type="button" className="post-reaction-member" key={member.id} onClick={() => {
            setReactionsOpen(false); showPerson(member.id);
          }}><Avatar person={member} size={42} /><span><strong>{member.name}</strong><small>{member.headline || 'LinkedUp member'}</small></span>
            <span className={`reaction-emoji ${reaction?.id ?? 'like'}`} title={reaction?.label ?? 'Like'}>{reaction?.emoji ?? '👍'}</span>
          </button>;
        })}
        {reactionMembers && 'data' in reactionMembers && !reactionMembers.data.length && <p className="muted">No reactions yet.</p>}
      </div>
    </Dialog>}
    {focused && <Dialog title="Post" close={() => setFocused(false)}
      className={`post-focus-dialog${hasFocusPreview ? '' : ' text-post-focus-dialog'}`}>
      <div className={`post-focus-layout${hasFocusPreview ? '' : ' is-text-only'}`}>
        {hasFocusPreview && <section className="post-focus-preview" aria-label="Post preview">
          <>
            <FeedPostMedia post={post} action={action} openJob={openJob} />
            {post.image && <img className="post-image" src={post.image} alt="Post media" />}
          </>
        </section>}
        <aside className="post-focus-details">
          <header className="post-focus-author"><Avatar person={post.author} size={42} />
            <span className="post-focus-author-copy"><strong>{post.author.name}</strong><small>{post.author.headline || 'LinkedUp member'} · {ago(post.createdAt)}</small></span>
            {!post.company && post.author.id !== dashboard.me.id && <button type="button" className="post-focus-follow"
              aria-pressed={post.followingAuthor} onClick={() => void action(`members/${post.author.id}/follow`,
                { active: !post.followingAuthor },post.followingAuthor ? 'Member unfollowed' : 'Member followed')}>
              {post.followingAuthor ? 'Following' : 'Follow'}
            </button>}
          </header>
          <section className="post-focus-thoughts">
            <h3>Thoughts</h3>
            {post.repostedBy?.thoughts && <p className="post-repost-thoughts">{post.repostedBy.thoughts}</p>}
            {post.body ? <FeedText text={post.body} /> : !post.repostedBy?.thoughts && <p className="muted">No additional thoughts.</p>}
          </section>
          <section className="post-focus-comments">
            <div className="post-focus-comments-heading"><h3>Comments</h3><span>{post.commentCount}</span></div>
            {commentComposer()}
            <div className="post-focus-comment-list">{commentList()}</div>
          </section>
          <div className="post-focus-actions" aria-label="Post actions">
            <details ref={focusReactionMenu} className="post-focus-reaction-control">
              <summary aria-label="React to post" title="Like" aria-disabled={!canParticipate}
                onClick={(event) => { if (!canParticipate) event.preventDefault(); }}>
                {selectedReaction ? <span>{selectedReaction.emoji}</span> : <ThumbsUp size={19} />}
              </summary>
              <div className="post-focus-reaction-picker" role="group" aria-label="Choose a reaction">
                {postReactions.map((item) => <button type="button" key={item.id} title={item.label} aria-label={item.label}
                  aria-pressed={post.reaction === item.id} disabled={!canParticipate} onClick={(event) => {
                    event.currentTarget.closest('details')?.removeAttribute('open');
                    void action(`posts/${post.id}/like`,post.reaction === item.id
                      ? { active: false } : { active: true, reaction: item.id });
                  }}><span className={`reaction-emoji ${item.id}`}>{item.emoji}</span></button>)}
              </div>
            </details>
            <button type="button" aria-label="Comment" title="Comment" disabled={!canComment}
              onClick={() => commentInput.current?.focus()}><MessageCircle size={19} /></button>
            <details ref={focusShareMenu} className="post-focus-share-control">
              <summary aria-label="Share" title="Share"><Share2 size={19} /></summary>
              <div className="post-share-menu">
                <div className="post-share-heading"><strong>Share with your contacts</strong><small>Send directly on LinkedUp</small></div>
                <label className="post-share-search"><Search size={15} /><span className="sr-only">Search contacts</span>
                  <input value={shareQuery} onChange={(event) => setShareQuery(event.target.value)} placeholder="Search contacts" maxLength={120} /></label>
                <div className="post-share-contacts">
                  {shareContacts.map((person) => <button type="button" key={person.id} disabled={Boolean(shareBusy)}
                    onClick={() => void shareWithContact(person)}><Avatar person={person} size={36} />
                    <span><strong>{person.name}</strong><small>{person.headline || 'LinkedUp contact'}</small></span><Send size={16} />
                  </button>)}
                  {!shareContacts.length && <p className="muted">No matching contacts.</p>}
                </div>
                {shareFooter()}
              </div>
            </details>
            <button type="button" aria-label={post.saved ? 'Unsave post' : 'Save post'} title={post.saved ? 'Unsave' : 'Save'}
              aria-pressed={post.saved} onClick={() => void action(`posts/${post.id}/bookmark`, { active: !post.saved })}>
              <Bookmark size={19} fill={post.saved ? 'currentColor' : 'none'} />
            </button>
          </div>
        </aside>
      </div>
    </Dialog>}
    {repostThoughts !== null && <Dialog title="Repost with your thoughts" close={() => setRepostThoughts(null)}>
      <form className="field-form" onSubmit={async (event) => {
        event.preventDefault();
        if (repostBusy || !repostThoughts.trim()) return;
        setRepostBusy(true);
        try {
          if (await action(`posts/${post.id}/repost`, { active: true, thoughts: repostThoughts }, 'Reposted with your thoughts')) {
            setRepostThoughts(null);
          }
        } finally { setRepostBusy(false); }
      }}>
        <label>Your thoughts<textarea autoFocus rows={5} maxLength={1000} value={repostThoughts}
          onChange={(event) => setRepostThoughts(event.target.value)} placeholder="What do you want to say about this post?" /></label>
        <div className="dialog-footer"><button type="button" className="button secondary" onClick={() => setRepostThoughts(null)}>Cancel</button>
          <button className="button primary" disabled={repostBusy || !repostThoughts.trim()}>{repostBusy ? 'Reposting…' : 'Repost'}</button></div>
      </form>
    </Dialog>}
  </article>;
}

type DiscoveryNews = { id: number; title: string; source: string; summary: string; url: string; category: string; publishedAt: string; readerCount: number };
type DiscoverySidebar = {
  news: DiscoveryNews[]; newsError: string | null;
  trending: { hashtag: string; category: string; posts: number }[];
  challenges: { id: 'case-of-the-day' | 'circuit-shift'; title: string; category: string;
    status: 'playing' | 'solved' | 'failed'; attempts: number; streak: number }[];
  challengeDay: string;
};
const compactNumber = new Intl.NumberFormat(undefined,{ notation: 'compact', maximumFractionDigits: 1 });

function HomeDiscovery() {
  const { snapshot, refresh } = useApiResource<DiscoverySidebar>('discovery/sidebar');
  const [showAllNews,setShowAllNews] = useState(false);
  const [selectedNews,setSelectedNews] = useState<DiscoveryNews>();
  const [newsDetail,setNewsDetail] = useState<DiscoveryNews>();
  const [newsBusy,setNewsBusy] = useState(false);
  const [newsDetailError,setNewsDetailError] = useState('');
  const data = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  async function openNews(item: DiscoveryNews) {
    setSelectedNews(item); setNewsDetail(undefined); setNewsDetailError(''); setNewsBusy(true);
    try { setNewsDetail(await api<DiscoveryNews>(`discovery/news/${item.id}/open`,{ method: 'POST' })); }
    catch (failure) { setNewsDetailError((failure as Error).message); }
    finally { setNewsBusy(false); }
  }
  const completed = data?.challenges.filter((challenge) => challenge.status === 'solved').length ?? 0;
  const streak = Math.max(0,...(data?.challenges.map((challenge) => challenge.streak) ?? []));
  return <>
    <section className="card discovery-card discovery-news-card">
      <div className="discovery-heading"><span className="side-heading-icon"><Newspaper size={17} /></span>
        <h2>LinkedUp News</h2><span className="discovery-info" title="Live attributed headlines from licensed RSS feeds"><Info size={16} /></span></div>
      {!snapshot && <div className="discovery-loading" role="status"><span /><span /><span /></div>}
      {snapshot && 'error' in snapshot && <div className="discovery-state"><p>{snapshot.error}</p>
        <button type="button" className="text-link" onClick={refresh}>Try again</button></div>}
      {data?.newsError && !data.news.length && <p className="discovery-state">{data.newsError}</p>}
      {data && !data.newsError && !data.news.length && <p className="discovery-state">No current stories are available.</p>}
      {data?.news.slice(0,showAllNews ? 9 : 4).map((item) => <button type="button" className="discovery-news-item"
        key={item.id} onClick={() => void openNews(item)}><strong>{item.title}</strong>
        <span>{item.source} · {ago(item.publishedAt)}{item.readerCount>0 && ` · ${compactNumber.format(item.readerCount)} readers`}</span></button>)}
      {(data?.news.length ?? 0)>4 && <button type="button" className="discovery-more" onClick={() => setShowAllNews(!showAllNews)}>
        {showAllNews ? 'Show less' : 'Show more'}</button>}
    </section>
    <section className="card discovery-card">
      <div className="discovery-heading"><span className="side-heading-icon orange-icon"><TrendingUp size={17} /></span><h2>Trending Topics</h2></div>
      {!snapshot && <div className="discovery-loading" role="status"><span /><span /></div>}
      {snapshot && 'error' in snapshot && <p className="discovery-state">Trending topics unavailable.</p>}
      {data && !data.trending.length && <p className="discovery-state">No professional hashtags are trending yet.</p>}
      {data?.trending.map((topic) => <Link className="trending-topic" key={topic.hashtag}
        href={`/feed?q=${encodeURIComponent(topic.hashtag)}`}><strong>{topic.hashtag}</strong>
        <span>{topic.category} · {topic.posts} {topic.posts===1 ? 'post' : 'posts'}</span></Link>)}
    </section>
    <section className="card discovery-card daily-challenges-card">
      <div className="discovery-heading"><span className="side-heading-icon green-icon"><Gamepad2 size={17} /></span><h2>Daily Challenges</h2></div>
      {data && <div className="challenge-summary"><span>{completed}/{data.challenges.length} completed</span>
        <span><Flame size={14} /> {streak} day streak</span></div>}
      {!snapshot && <div className="discovery-loading" role="status"><span /><span /></div>}
      {snapshot && 'error' in snapshot && <div className="discovery-state"><p>Daily challenges unavailable.</p>
        <button type="button" className="text-link" onClick={refresh}>Try again</button></div>}
      {data && !data.challenges.length && <p className="discovery-state">No challenge is scheduled today.</p>}
      {data?.challenges.map((challenge) => <Link className="daily-challenge" key={challenge.id} href={`/games?game=${challenge.id}`}>
        <span><strong>{challenge.title}</strong><small>{challenge.category}</small></span>
        <span className={`challenge-status ${challenge.status}`}>{challenge.status==='solved' ? 'Done' : challenge.status==='failed' ? 'Finished' : 'Play'}</span>
      </Link>)}
    </section>
    {selectedNews && <Dialog title="LinkedUp News" close={() => { setSelectedNews(undefined); setNewsDetail(undefined); }} className="news-detail-dialog"
      error={newsDetailError}><article className="news-detail">
        {newsBusy && <p className="muted" role="status">Loading story summary…</p>}
        {newsDetail && <><span className="status violet">{newsDetail.category}</span><h2>{newsDetail.title}</h2>
          <p className="news-detail-meta">{newsDetail.source} · {ago(newsDetail.publishedAt)}
            {newsDetail.readerCount>0 && ` · ${compactNumber.format(newsDetail.readerCount)} LinkedUp readers`}</p>
          <p className="body-copy">{newsDetail.summary}</p>
          <a className="button primary" href={newsDetail.url} target="_blank" rel="noopener noreferrer">Read original article</a></>}
      </article></Dialog>}
  </>;
}

export function HomeAside({ dashboard }: { dashboard: Dashboard }) {
  const aside = useRef<HTMLElement>(null);
  useEffect(() => {
    const column = aside.current;
    if (!column) return;
    const observer = new ResizeObserver(() => {
      column.style.setProperty('--home-aside-height', `${column.getBoundingClientRect().height}px`);
    });
    observer.observe(column, { box: 'border-box' });
    return () => observer.disconnect();
  }, []);

  const verified = dashboard.projects.filter((project) => project.verifiedAt).length;
  return <aside ref={aside} className="home-aside" aria-label="Profile and recommendations" onFocusCapture={(event) => {
    const column = event.currentTarget;
    const offset = event.target.getBoundingClientRect().top - column.getBoundingClientRect().top;
    column.style.setProperty('--home-aside-focus-offset', `${offset}px`);
  }}>
    <section className="card profile-mini">
      <div className="profile-pattern"><span /><span /><span /></div>
      <div className="profile-mini-body">
        <Link href="/profile" className="avatar-border" aria-label={`Open ${dashboard.me.name}'s profile`}>
          <Avatar person={dashboard.me} size={60} />
        </Link>
        <Link href="/profile" className="profile-mini-name">{dashboard.me.name}</Link>
        <p>{dashboard.me.headline || 'Linkedup Pro member'}</p>
        <div className="mini-metrics">
          <div><strong>{dashboard.me.connections}</strong><span>Connections</span></div>
          <div><strong>{verified}</strong><span>Verified projects</span></div>
        </div>
      </div>
    </section>
    <HomeDiscovery />
  </aside>;
}

export function Timeline({ events }: { events: Dashboard['applications'][number]['timeline'] }) {
  return <ol className="timeline">{events.map((event, index) => <li key={`${event.createdAt}-${index}`}><span className={index === 0 ? 'latest' : ''} /><div><strong>{event.status}</strong><small>{day(event.createdAt)}</small></div></li>)}</ol>;
}

export function ResumeLink({ application }: { application: Resume }) {
  if (application.resumeFileName) {
    return <a className="text-link resume-link" href={`/api/applications/${application.id}/resume`} download>
      <Download size={15} /> <span>{application.resumeFileName}</span>
    </a>;
  }
  if (application.resumeUrl) {
    return <a className="text-link resume-link" href={application.resumeUrl} target="_blank" rel="noreferrer">Résumé link <ExternalLink size={13} /></a>;
  }
  return null;
}

export function ProjectItem({ project }: { project: Project }) {
  return <article className="project-item"><div className="tile-icon"><FolderOpen size={20} /></div>
    <div><h3>{project.title}</h3><p>{project.contribution}</p>
      <div className="project-tags">{project.verifiedAt ? <span className="status green"><BadgeCheck size={15} /> Confirmed{project.verifier ? ` by ${project.verifier}` : ''}</span> :
        project.verifierId ? <span className="status violet">Verification requested</span> : null}
        {project.isPublic === false && <span className="status">Private</span>}
        {project.url && <a className="text-link" target="_blank" rel="noreferrer" href={project.url}>View work <ExternalLink size={13} /></a>}
      </div>
    </div></article>;
}

export function JobListItem({ job, application, from, companySource, save, saving }: {
  job: Job; application?: Dashboard['applications'][number]; from?: JobPageSource; companySource?: CompanyJobAttribution;
  save: () => void; saving?: boolean;
}) {
  const closed = job.closed || job.deadlinePassed;
  return <article className="card job-card job-link-card">
    <div className="job-card-top"><div className="job-title"><Company job={job} size="large" />
      <div><h3><Link className="job-card-link" prefetch={false} href={companySource ? companyJobHref(job.id,companySource) : jobPageHref(job.id, from)}>{job.title}</Link></h3><small>{job.company}</small></div></div>
      <button type="button" className="icon-btn" aria-pressed={job.saved} aria-label={job.saved ? 'Remove saved job' : 'Save job'}
        disabled={saving || (closed && !job.saved)} onClick={save}><Bookmark size={20} fill={job.saved ? 'currentColor' : 'none'} /></button>
    </div>
    <div className="job-tags"><span><MapPin size={15} /> {job.location}</span><span>{job.workMode}</span><span>{job.employmentType}</span>
      {closed ? <span>Closed</span> : job.applicationDeadline && <span>Apply by {day(job.applicationDeadline)}</span>}</div>
    <div className="job-card-foot"><strong>{job.salary}</strong><span>{application?.timeline[0]?.status ||
      (job.matchedSkills ? `${job.matchedSkills} matching ${job.matchedSkills===1 ? 'skill' : 'skills'}` : ago(job.createdAt))}</span></div>
  </article>;
}

export function SortSelect({ sort, update }: { sort: string; update: (sort: string) => void }) {
  return <label className="select-pill"><span className="sr-only">Sort posts</span><select value={sort} onChange={(event) => update(event.target.value)}>
    <option value="latest">Latest</option><option value="popular">Most liked</option><option value="recommended">Recommended for you</option>
  </select><ChevronDown size={15} /></label>;
}

export function Notifications({ dashboard, action, go }: { dashboard: Dashboard; action: Action; go: (view: View) => void }) {
  const router = useRouter();
  const unread = dashboard.notifications.filter((notice) => !notice.seen).length;
  function openNotice(notice: Dashboard['notifications'][number]) {
    if (notice.splitClueMatchId) return void router.push(`/games?game=split-clues&match=${notice.splitClueMatchId}`);
    if (notice.eventId) return void router.push(`/events/${notice.eventId}`);
    if (notice.postId) return void (router.push(`/feed?post=${notice.postId}`));
    if (notice.threadId) return void (router.push(`/messages?thread=${notice.threadId}`));
    if (notice.jobId) return void (router.push(`/jobs/${notice.jobId}`));
    if (notice.articleId) return void (router.push(`/publications?article=${notice.articleId}`));
    if (notice.companyId) {
      const tab = notice.category === 'Company inbox' ? '?tab=inbox' : notice.category === 'Company message' ? '?tab=messages' : '';
      return void router.push(`/companies/${notice.companyId}${tab}`);
    }
    if (notice.serviceRequestId) return void (router.push(serviceRequestHref(notice.serviceRequestId)));
    if (notice.category === 'Support') return void router.push('/settings#support');
    if (notice.category === 'Sales') return void (router.push('/sales?tab=pipeline&view=due'));
    if (notice.category === 'Network' && notice.networkSection) return void (router.push(`/network?tab=${notice.networkSection}`));
    go(notice.category === 'Jobs' ? 'jobs' : notice.category === 'Messages' ? 'messages' : notice.category === 'Campaigns' ? 'advertising' :
      notice.category === 'Network' ? 'network' : notice.category === 'Groups' ? 'groups' :
      notice.category === 'Events' ? 'events' : notice.category === 'Publications' ? 'publications' : notice.category === 'Learning' ? 'learning' :
      notice.category === 'Companies' ? 'companies' : 'profile');
  }
  return <details className="notifications post-menu">
    <summary aria-label={unread ? `${unread} unread notifications` : 'Notifications'} className="icon-btn"><Bell size={21} />{unread > 0 && <span className="notification-dot" />}</summary>
    <div className="menu-panel notification-panel"><div className="notification-heading"><strong>Notifications</strong>{unread > 0 && <button onClick={() => action('notifications/read')}>Mark all read</button>}</div>
      {dashboard.notifications.length ? dashboard.notifications.map((notice) => notice.collaborationId && notice.collaborationStatus === 'pending'
        ? <div className="notification-item collaboration-notification" key={notice.id}>
          <button className="collaboration-notification-main" onClick={() => openNotice(notice)}>
            <span className={notice.seen ? '' : 'notice-new'} /><span>{notice.message}<small>{ago(notice.createdAt)}</small></span>
          </button>
          <div className="collaboration-notification-actions">
            <button className="button primary compact" onClick={() => void action(`collaborations/${notice.collaborationId}`, { action: 'accept' }, 'Collaboration accepted')}>Accept</button>
            <button className="button secondary compact" onClick={() => void action(`collaborations/${notice.collaborationId}`, { action: 'decline' }, 'Collaboration declined')}>Decline</button>
          </div>
        </div>
        : <button className="notification-item" key={notice.id} onClick={(event) => {
          event.currentTarget.closest('details')?.removeAttribute('open'); openNotice(notice);
        }}><span className={notice.seen ? '' : 'notice-new'} /><div>{notice.message}
          {notice.serviceRequestId && <small className="notification-service-context">Services{notice.serviceRequestTitle && ` · ${notice.serviceRequestTitle}`}</small>}
          <small>{ago(notice.createdAt)}</small>
        </div></button>) :
        <p className="empty-notifications">You’re all caught up.</p>}
    </div>
  </details>;
}
