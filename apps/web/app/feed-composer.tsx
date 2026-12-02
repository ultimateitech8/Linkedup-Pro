'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  AtSign, Bold, BriefcaseBusiness, Building2, ChartNoAxesColumn, ChevronDown, Clock3, Crop, Ellipsis, FileText, ImagePlus, Link2,
  MessageCircle, PartyPopper, Pencil, Play, RotateCcw, RotateCw, Search, Smile, Sparkles, UserRoundPlus, UsersRound, X
} from 'lucide-react';
import { AiDraftPanel } from './ai-draft';
import { useApiResource } from './api-resource';
import { Avatar, BrandAvatar, Dialog } from './components';
import type { Action, Dashboard, Job } from './data';

type ContentType = 'text' | 'photos' | 'document' | 'video' | 'poll' | 'job' | 'celebration';
type Attachment = { id: number; file: File };
type ComposerGroup = { id: number; name: string; membership: 'none' | 'active' | 'pending' | 'invited' };
type CollaboratorCandidate = {
  kind: 'person' | 'company'; id: string | number; name: string; headline: string; image?: string | null;
  hasLogo?: boolean; updatedAt?: string;
};
type CropRect = { x: number; y: number; width: number; height: number };

const emojis = ['😀','😂','🥰','😍','😊','🙌','👏','👍','🎉','🔥','✨','💜','💡','🚀','💼','📣','✅','🌟','🤝','💪'];

function postDocument(value: string): JSONContent {
  return { type: 'doc', content: value.split('\n').map((line) => ({
    type: 'paragraph', content: line ? [{ type: 'text', text: line }] : undefined
  })) };
}

function postText(document: JSONContent) {
  const serialize = (node: JSONContent): string => {
    if (node.type === 'text') {
      const value = node.text ?? '';
      return node.marks?.some((mark) => mark.type === 'bold') && value ? `**${value}**` : value;
    }
    if (node.type === 'hardBreak') return '\n';
    return node.content?.map(serialize).join('') ?? '';
  };
  return document.content?.map(serialize).join('\n') ?? '';
}

async function rotateMedia(file: File, clockwise: boolean) {
  const source = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = source.height;
  canvas.height = source.width;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This image could not be edited.');
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((clockwise ? 1 : -1) * Math.PI / 2);
  context.drawImage(source, -source.width / 2, -source.height / 2);
  source.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => {
    if (result) resolve(result); else reject(new Error('This image could not be edited.'));
  }, file.type, .92));
  return new File([blob], file.name, { type: file.type, lastModified: Date.now() });
}

async function cropMedia(file: File, area: CropRect) {
  const source = await createImageBitmap(file);
  const cropWidth = Math.max(1, Math.round(source.width * area.width));
  const cropHeight = Math.max(1, Math.round(source.height * area.height));
  const left = Math.round(source.width * area.x);
  const top = Math.round(source.height * area.y);
  const canvas = document.createElement('canvas');
  canvas.width = cropWidth;
  canvas.height = cropHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This image could not be cropped.');
  context.drawImage(source, left, top, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
  source.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => {
    if (result) resolve(result); else reject(new Error('This image could not be cropped.'));
  }, file.type, .92));
  return new File([blob], file.name, { type: file.type, lastModified: Date.now() });
}

export function localDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

function ComposerOption({ title, remove, children }: { title: string; remove: () => void; children: ReactNode }) {
  return <section className="compose-option" aria-label={title}>
    <div className="compose-option-heading"><strong>{title}</strong><button type="button" className="icon-btn"
      aria-label={`Remove ${title.toLowerCase()}`} onClick={remove}><X size={17} /></button></div>
    {children}
  </section>;
}

function CollaboratorAvatar({ collaborator, size = 34 }: { collaborator: CollaboratorCandidate; size?: number }) {
  return collaborator.kind === 'company'
    ? <BrandAvatar brand={{ id: Number(collaborator.id), name: collaborator.name, hasLogo: Boolean(collaborator.hasLogo),
      updatedAt: collaborator.updatedAt ?? '' }} size={size} />
    : <Avatar person={{ name: collaborator.name, image: collaborator.image ?? null }} size={size} />;
}

function AttachmentRow({ file, photo, edit, remove }: { file: File; photo: boolean; edit?: () => void; remove: () => void }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!image.current) return;
    const url = URL.createObjectURL(file);
    image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return <li className="compose-attachment">
    {photo ? <img ref={image} className="compose-thumbnail" alt="" /> : <FileText size={23} />}
    <span title={file.name}>{file.name}</span>
    {edit && <button type="button" className="text-link compose-media-edit" onClick={(event) => {
      event.stopPropagation(); edit();
    }}><Pencil size={15} /> Edit</button>}
    <button type="button" className="icon-btn" aria-label={`Remove ${file.name}`} onClick={(event) => {
      event.stopPropagation(); remove();
    }}><X size={17} /></button>
  </li>;
}

function MediaEditor({ file, busy, close, rotate, crop }: {
  file: File; busy: boolean; close: () => void; rotate: (clockwise: boolean) => void; crop: (area: CropRect) => void;
}) {
  const [source, setSource] = useState('');
  const [cropOpen, setCropOpen] = useState(false);
  const [cropArea, setCropArea] = useState<CropRect>({ x: .1, y: .1, width: .8, height: .8 });
  const cropImage = useRef<HTMLImageElement>(null);
  const cropAction = useRef<{
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; startX: number; startY: number; area: CropRect; imageWidth: number; imageHeight: number;
  } | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function beginCrop(event: ReactPointerEvent<HTMLElement>, mode: 'move' | 'nw' | 'ne' | 'sw' | 'se') {
    const bounds = cropImage.current?.getBoundingClientRect();
    if (!bounds) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    cropAction.current = { mode, startX: event.clientX, startY: event.clientY, area: cropArea,
      imageWidth: bounds.width, imageHeight: bounds.height };
  }

  function moveCrop(event: ReactPointerEvent<HTMLDivElement>) {
    const action = cropAction.current;
    if (!action) return;
    event.preventDefault();
    const dx = (event.clientX - action.startX) / action.imageWidth;
    const dy = (event.clientY - action.startY) / action.imageHeight;
    const minimum = .08;
    let { x, y, width, height } = action.area;
    if (action.mode === 'move') {
      x = Math.min(1 - width, Math.max(0, x + dx));
      y = Math.min(1 - height, Math.max(0, y + dy));
    } else {
      if (action.mode === 'nw' || action.mode === 'sw') {
        const nextX = Math.min(x + width - minimum, Math.max(0, x + dx));
        width += x - nextX; x = nextX;
      } else width = Math.min(1 - x, Math.max(minimum, width + dx));
      if (action.mode === 'nw' || action.mode === 'ne') {
        const nextY = Math.min(y + height - minimum, Math.max(0, y + dy));
        height += y - nextY; y = nextY;
      } else height = Math.min(1 - y, Math.max(minimum, height + dy));
    }
    setCropArea({ x, y, width, height });
  }

  return <section className="compose-media-editor" aria-label={`Edit ${file.name}`}>
    <div className="compose-option-heading"><strong>Edit media</strong><button type="button" className="icon-btn"
      aria-label="Close media editor" onClick={(event) => { event.stopPropagation(); close(); }}><X size={17} /></button></div>
    {source && <div className={`compose-media-preview${cropOpen ? ' is-cropping' : ''}`}>
      <div className="compose-media-image">
        <img ref={cropImage} src={source} alt="Media preview" draggable={false} />
        {cropOpen && <div className="compose-crop-box" style={{ left: `${cropArea.x * 100}%`, top: `${cropArea.y * 100}%`,
          width: `${cropArea.width * 100}%`, height: `${cropArea.height * 100}%` }}
          onPointerDown={(event) => beginCrop(event, 'move')} onPointerMove={moveCrop}
          onPointerUp={() => { cropAction.current = null; }} onPointerCancel={() => { cropAction.current = null; }}>
          <span className="compose-crop-grid" aria-hidden="true" />
          {(['nw','ne','sw','se'] as const).map((corner) => <button type="button" key={corner}
            className={`compose-crop-handle ${corner}`} aria-label={`Resize crop from ${corner}`}
            onPointerDown={(event) => beginCrop(event, corner)} />)}
        </div>}
      </div>
    </div>}
    <div className="compose-media-actions">
      <button type="button" className="button secondary compact" aria-expanded={cropOpen} disabled={busy}
        onClick={() => { setCropArea({ x: .1, y: .1, width: .8, height: .8 }); setCropOpen(!cropOpen); }}><Crop size={17} /> Crop</button>
      <button type="button" className="button secondary compact" disabled={busy} onClick={() => rotate(false)}><RotateCcw size={17} /> Rotate left</button>
      <button type="button" className="button secondary compact" disabled={busy} onClick={() => rotate(true)}><RotateCw size={17} /> Rotate right</button>
      <button type="button" className="button primary compact" disabled={busy} onClick={close}>Done</button>
    </div>
    {cropOpen && <div className="compose-crop-options" role="group" aria-label="Crop controls">
      <span>Drag the box and resize it from the corners.</span>
      <button type="button" className="button secondary compact" disabled={busy} onClick={() => setCropOpen(false)}>Cancel</button>
      <button type="button" className="button primary compact" disabled={busy} onClick={() => { crop(cropArea); setCropOpen(false); }}>Apply crop</button>
    </div>}
  </section>;
}

export function FeedComposer({ dashboard, draft, jobId, initial, group, action, close, error }: {
  dashboard: Dashboard; draft?: string; jobId?: number; initial?: 'media' | 'poll' | 'collaborate';
  group?: { id: number; name: string };
  action: Action; close: () => void; error?: string;
}) {
  const router = useRouter();
  const [type, setType] = useState<ContentType>(jobId ? 'job' : initial === 'poll' ? 'poll' : initial === 'media' ? 'photos' : 'text');
  const [bodyText, setBodyText] = useState(draft ?? '');
  const [destination, setDestination] = useState(group ? 'group' : 'members');
  const [selectedGroup, setSelectedGroup] = useState(group ? String(group.id) : '');
  const [collaboratorsOpen, setCollaboratorsOpen] = useState(initial === 'collaborate');
  const [collaboratorTab, setCollaboratorTab] = useState<'people' | 'companies'>('people');
  const [collaboratorQuery, setCollaboratorQuery] = useState('');
  const [collaborators, setCollaborators] = useState<CollaboratorCandidate[]>([]);
  const [later, setLater] = useState(false);
  const [uploads, setUploads] = useState<Attachment[]>([]);
  const [options, setOptions] = useState(2);
  const [busy, setBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const [mentionsOpen, setMentionsOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [editingMedia, setEditingMedia] = useState<number | null>(null);
  const [editingMediaBusy, setEditingMediaBusy] = useState(false);
  const [aiSource, setAiSource] = useState<string | null>(null);
  const [localError, setLocalError] = useState('');
  const photoInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const schedule = useRef<HTMLButtonElement>(null);
  const attachmentId = useRef(0);
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit.configure({
      blockquote: false, bulletList: false, code: false, codeBlock: false, heading: false,
      horizontalRule: false, italic: false, orderedList: false, strike: false, underline: false
    })],
    content: postDocument(draft ?? ''),
    editorProps: { attributes: {
      class: 'compose-writing', role: 'textbox', 'aria-label': 'Post', 'aria-multiline': 'true'
    } },
    onUpdate: ({ editor: current }) => setBodyText(postText(current.getJSON()))
  });

  useEffect(() => { editor?.commands.focus('end'); }, [editor]);
  useLayoutEffect(() => {
    if (initial === 'media') photoInput.current?.click();
  }, [initial]);

  const jobs = dashboard.jobs.filter((job) => !job.closed);
  const listedJob = jobs.find((job) => job.id === jobId);
  const { snapshot: sharedJob } = useApiResource<Pick<Job, 'id' | 'title' | 'company' | 'closed'>>(jobId && !listedJob ? `jobs/${jobId}` : null);
  const additionalJob = sharedJob && 'data' in sharedJob && !sharedJob.data.closed ? sharedJob.data : undefined;
  const jobOptions = additionalJob ? [additionalJob, ...jobs] : jobs;
  const initialJob = listedJob?.id ?? additionalJob?.id;
  const wantsFiles = type === 'photos' || type === 'document';
  const hasContent = Boolean(bodyText.trim() || link.trim() || uploads.length || (type !== 'text' && !wantsFiles));
  const hasDestination = destination !== 'group' || Boolean(selectedGroup);
  const { snapshot: companies } = useApiResource<{ id: number; name: string }[]>(mentionsOpen ? 'companies' : null);
  const { snapshot: groupSnapshot } = useApiResource<ComposerGroup[]>(group ? null : 'groups');
  const groups = groupSnapshot && 'data' in groupSnapshot ? groupSnapshot.data.filter((group) => group.membership === 'active') : [];
  const collaboratorPath = collaboratorsOpen
    ? `feed/collaborators?type=${collaboratorTab}&q=${encodeURIComponent(collaboratorQuery.trim())}` : null;
  const { snapshot: collaboratorSnapshot } = useApiResource<CollaboratorCandidate[]>(collaboratorPath);
  const collaboratorResults = collaboratorSnapshot && 'data' in collaboratorSnapshot ? collaboratorSnapshot.data : [];

  function collaboratorKey(item: Pick<CollaboratorCandidate,'kind' | 'id'>) {
    return `${item.kind}:${item.id}`;
  }

  function addCollaborator(candidate: CollaboratorCandidate) {
    if (collaborators.length >= 5 || collaborators.some((item) => collaboratorKey(item) === collaboratorKey(candidate))) return;
    setCollaborators((current) => [...current,candidate]);
    setLocalError('');
  }

  function closeMore() {
    setMoreOpen(false);
    more.current?.focus();
  }

  function chooseType(next: ContentType) {
    closeMore();
    if (next === type) return;
    setType(next);
    setUploads([]);
    setOptions(2);
    setLocalError('');
  }

  function attach(files: File[], next: 'photos' | 'document') {
    if (!files.length) return;
    const existing = next === 'photos' && type === 'photos' ? uploads : [];
    const imageTypes = new Set(['image/jpeg','image/png','image/webp']);
    if (next === 'photos' && files.some((file) => !imageTypes.has(file.type))) {
      setLocalError('Media supports JPG, PNG, and WebP images only. Add PDFs from More → PDF document.');
      return;
    }
    if (files.length + existing.length > 5 || files.some((file) => file.size > 5 * 1024 * 1024)) {
      setLocalError('Choose up to five photos or one PDF, up to 5 MB per file.');
      return;
    }
    setUploads([...existing, ...files.map((file) => ({ id: attachmentId.current++, file }))]);
    setType(next);
    setLocalError('');
  }

  function removeAttachment(id: number) {
    const remaining = uploads.filter((item) => item.id !== id);
    setUploads(remaining);
    if (editingMedia === id) setEditingMedia(null);
    if (!remaining.length) setType('text');
    setLocalError('');
    editor?.commands.focus();
  }

  function makeBold() {
    if (!editor || editor.state.selection.empty) return editor?.commands.focus();
    editor.chain().focus().toggleBold().run();
    if (postText(editor.getJSON()).length > 3000) editor.chain().focus().undo().run();
    else setLocalError('');
  }

  async function rotateAttachment(id: number, clockwise: boolean) {
    const attachment = uploads.find((item) => item.id === id);
    if (!attachment || editingMediaBusy) return;
    setEditingMediaBusy(true);
    setLocalError('');
    try {
      const file = await rotateMedia(attachment.file, clockwise);
      if (file.size > 5 * 1024 * 1024) throw new Error('The edited image must be up to 5 MB.');
      setUploads((current) => current.map((item) => item.id === id ? { ...item, file } : item));
    } catch (failure) {
      setLocalError((failure as Error).message);
    } finally {
      setEditingMediaBusy(false);
    }
  }

  async function cropAttachment(id: number, area: CropRect) {
    const attachment = uploads.find((item) => item.id === id);
    if (!attachment || editingMediaBusy) return;
    setEditingMediaBusy(true);
    setLocalError('');
    try {
      const file = await cropMedia(attachment.file, area);
      if (file.size > 5 * 1024 * 1024) throw new Error('The cropped image must be up to 5 MB.');
      setUploads((current) => current.map((item) => item.id === id ? { ...item, file } : item));
    } catch (failure) {
      setLocalError((failure as Error).message);
    } finally {
      setEditingMediaBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !hasContent) return;
    setLocalError('');
    const form = new FormData(event.currentTarget);
    const get = (key: string) => String(form.get(key) ?? '').trim();
    const publishAt = later ? new Date(get('publishAt')) : undefined;
    if (publishAt && (!Number.isFinite(publishAt.getTime()) || publishAt.getTime() <= Date.now())) {
      setLocalError('Choose a publish time in the future.');
      return;
    }
    if (bodyText.length > 3000) {
      setLocalError('Posts can contain up to 3,000 characters.');
      return;
    }
    if (destination === 'group' && !selectedGroup) {
      setLocalError('Choose a group for this post.');
      return;
    }
    const groupId = destination === 'group' ? Number(selectedGroup) : undefined;
    const body = {
      body: bodyText.trim(),
      audience: destination === 'connections' ? 'connections' : 'members', link: get('link'),
      commentAudience: get('commentAudience'),
      collaborators: collaborators.map((item) => ({ kind: item.kind, id: item.kind === 'company' ? Number(item.id) : String(item.id) })),
      ...(groupId && { groupId }),
      mentionedMembers: get('mentionedMember') ? [get('mentionedMember')] : [],
      mentionedCompanies: get('mentionedCompany') ? [Number(get('mentionedCompany'))] : [],
      ...(publishAt && { publishAt: publishAt.toISOString() }),
      ...(type === 'poll' && { poll: { question: get('question'), days: Number(get('days')),
        options: Array.from({ length: options }, (_, index) => get(`option-${index}`)) } }),
      ...(type === 'video' && { video: get('video') }),
      ...(type === 'job' && { jobId: Number(get('job')) }),
      ...(type === 'celebration' && { celebration: get('celebration') }),
      attachmentAlts: uploads.map(({ id }) => get(`alt-${id}`))
    };
    const media = new FormData();
    media.set('post', JSON.stringify(body));
    for (const { file } of uploads) media.append('attachments', file);
    setBusy(true);
    try {
      if (await action('posts', uploads.length ? media : body, later ? 'Post scheduled' : 'Post published')) close();
    } finally { setBusy(false); }
  }

  const tools = [
    ...(type === 'photos' ? [] : [{ label: 'PDF document', Icon: FileText, select: () => { closeMore(); pdfInput.current?.click(); } }]),
    { label: 'Poll', Icon: ChartNoAxesColumn, select: () => chooseType('poll') },
    { label: 'YouTube video', Icon: Play, select: () => chooseType('video') },
    { label: 'Share a job', Icon: BriefcaseBusiness, select: () => chooseType('job') },
    { label: 'Celebration', Icon: PartyPopper, select: () => chooseType('celebration') },
    { label: 'Add link', Icon: Link2, select: () => { closeMore(); setLinkOpen(true); } },
    { label: 'Mention', Icon: AtSign, select: () => { closeMore(); setMentionsOpen(true); } },
    ...(dashboard.me.aiAvailable ? [{ label: 'Draft with AI', Icon: Sparkles, select: () => { closeMore(); setAiSource(bodyText); } }] : [])
  ];

  const editedMedia = uploads.find((item) => item.id === editingMedia);

  return <Dialog title="Create a post" close={close} className="post-composer">
    <form className="field-form post-composer-form" onSubmit={submit}>
      <div className="post-composer-body">
        <div className="compose-person">
          <Avatar person={dashboard.me} size={42} />
          <div className="compose-identity">
            <strong>{dashboard.me.name}</strong>
            <div className="compose-identity-controls">
              {group ? <span className="compose-locked-group" title={`Posting in ${group.name}`}><UsersRound size={14} />{group.name}</span> :
                <label className="compose-audience">
                  <UsersRound size={14} />
                  <select name="destination" aria-label="Post destination" value={destination} onChange={(event) => setDestination(event.target.value)}>
                    <option value="members">All members</option><option value="connections">Connections only</option>
                    <option value="group">Group only</option>
                  </select>
                </label>}
              <label className="compose-comment-access">
                <MessageCircle size={14} />
                <select name="commentAudience" aria-label="Who can comment" defaultValue="members">
                  <option value="members">Anyone can comment</option>
                  <option value="connections">Connections can comment</option>
                  <option value="none">No comments</option>
                </select>
              </label>
            </div>
          </div>
        </div>
        {editor && <EditorContent editor={editor} />}
        <input type="hidden" name="body" value={bodyText} />
        <section className={`compose-collaboration${collaboratorsOpen ? ' is-open' : ''}`}>
          <button type="button" className="compose-collaboration-toggle" aria-expanded={collaboratorsOpen}
            onClick={() => setCollaboratorsOpen(!collaboratorsOpen)}>
            <span className="compose-collaboration-icon"><UserRoundPlus size={18} /></span>
            <span><strong>Create Together</strong><small>Invite Collaborators</small></span>
            {collaborators.length > 0 && <span className="compose-collaboration-count">{collaborators.length}/5</span>}
            <ChevronDown size={18} />
          </button>
          {collaboratorsOpen && <div className="compose-collaboration-panel">
            {collaborators.length > 0 && <div className="collaborator-chips" aria-label="Selected collaborators">
              {collaborators.map((item) => <span className="collaborator-chip" key={collaboratorKey(item)}>
                <CollaboratorAvatar collaborator={item} size={25} /><span>{item.name}</span>
                <button type="button" aria-label={`Remove ${item.name}`} onClick={() => setCollaborators((current) =>
                  current.filter((candidate) => collaboratorKey(candidate) !== collaboratorKey(item)))}><X size={13} /></button>
              </span>)}
            </div>}
            <div className="collaborator-tabs" role="tablist" aria-label="Collaborator type">
              <button type="button" role="tab" aria-selected={collaboratorTab === 'people'}
                onClick={() => { setCollaboratorTab('people'); setCollaboratorQuery(''); }}><UsersRound size={15} /> People</button>
              <button type="button" role="tab" aria-selected={collaboratorTab === 'companies'}
                onClick={() => { setCollaboratorTab('companies'); setCollaboratorQuery(''); }}><Building2 size={15} /> Company Pages</button>
            </div>
            <label className="collaborator-search"><Search size={16} /><span className="sr-only">Search collaborators</span>
              <input value={collaboratorQuery} onChange={(event) => setCollaboratorQuery(event.target.value)}
                placeholder={collaboratorTab === 'people' ? 'Search people' : 'Search company pages'} maxLength={120} /></label>
            <div className="collaborator-results" aria-live="polite">
              {!collaboratorSnapshot && <p className="muted">Loading suggestions…</p>}
              {collaboratorSnapshot && 'error' in collaboratorSnapshot && <p className="form-error">{collaboratorSnapshot.error}</p>}
              {collaboratorResults.map((candidate) => {
                const selected = collaborators.some((item) => collaboratorKey(item) === collaboratorKey(candidate));
                return <div className="collaborator-result" key={collaboratorKey(candidate)}>
                  <CollaboratorAvatar collaborator={candidate} />
                  <span><strong>{candidate.name}</strong><small>{candidate.headline || (candidate.kind === 'company' ? 'Company Page' : 'LinkedUp member')}</small></span>
                  <button type="button" className={`button compact ${selected ? 'secondary' : 'primary'}`} disabled={selected || collaborators.length >= 5}
                    onClick={() => addCollaborator(candidate)}>{selected ? 'Added' : 'Add'}</button>
                </div>;
              })}
              {collaboratorSnapshot && 'data' in collaboratorSnapshot && !collaboratorResults.length &&
                <p className="muted">No matching collaborators.</p>}
            </div>
            <small className="collaborator-limit">Invite up to 5 collaborators. They’ll appear after accepting.</small>
          </div>}
        </section>
        {destination === 'group' && !group && <ComposerOption title="Post to a group" remove={() => { setDestination('members'); setSelectedGroup(''); }}>
          {groups.length ? <label>Group<select autoFocus value={selectedGroup} onChange={(event) => setSelectedGroup(event.target.value)} required>
            <option value="">Choose a group</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select></label> : <div className="compose-group-empty">
            <p className="muted">Join a group before sharing a post only with that group.</p>
            <button type="button" className="button secondary compact" onClick={() => { close(); router.push('/groups'); }}>Browse groups</button>
          </div>}
        </ComposerOption>}
        {emojiOpen && <div className="compose-emoji-picker" role="group" aria-label="Choose an emoji">
          <div className="compose-option-heading"><strong>Emojis</strong><button type="button" className="icon-btn" aria-label="Close emoji picker"
            onClick={() => { setEmojiOpen(false); editor?.commands.focus(); }}><X size={17} /></button></div>
          <div className="compose-emoji-grid">{emojis.map((emoji) => <button type="button" key={emoji} aria-label={`Insert ${emoji}`}
            onClick={() => editor?.chain().focus().insertContent(emoji).run()}>{emoji}</button>)}</div>
        </div>}
        <input hidden ref={photoInput} aria-label="Media" type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(event) => {
          attach(Array.from(event.target.files ?? []), 'photos');
          event.target.value = '';
        }} />
        <input hidden ref={pdfInput} aria-label="PDF document" type="file" accept=".pdf,application/pdf" onChange={(event) => {
          attach(Array.from(event.target.files ?? []), 'document');
          event.target.value = '';
        }} />

        {wantsFiles && <div className="compose-option">
          <ul className="compose-attachments" aria-label={type === 'photos' ? 'Media' : 'Document'}>
            {uploads.map(({ id, file }) => <AttachmentRow key={id} file={file} photo={type === 'photos'}
              edit={type === 'photos' ? () => setEditingMedia(id) : undefined} remove={() => removeAttachment(id)} />)}
          </ul>
          {editedMedia && type === 'photos' && <MediaEditor file={editedMedia.file} busy={editingMediaBusy}
            close={() => setEditingMedia(null)} rotate={(clockwise) => void rotateAttachment(editedMedia.id, clockwise)}
            crop={(area) => void cropAttachment(editedMedia.id, area)} />}
          {type === 'photos' && <details className="compose-photo-details">
            <summary>Photo descriptions <small>Optional</small></summary>
            {uploads.map(({ id }, index) => <label key={id}>Photo {index + 1} description
              <input name={`alt-${id}`} maxLength={240} placeholder="Describe the image" />
            </label>)}
          </details>}
        </div>}

        {type === 'video' && <ComposerOption title="YouTube video" remove={() => chooseType('text')}>
          <label>YouTube link<input autoFocus name="video" type="url" required maxLength={2048} placeholder="https://…" /></label>
        </ComposerOption>}
        {type === 'job' && <ComposerOption title="Share a job" remove={() => chooseType('text')}>
          <label>Open job<select key={initialJob ?? 'no-preselection'} autoFocus={!jobId} name="job" defaultValue={initialJob ?? ''} required>
            <option value="">Select a job</option>{jobOptions.map((job) => <option key={job.id} value={job.id}>{job.title} · {job.company}</option>)}
          </select></label>
        </ComposerOption>}
        {type === 'celebration' && <ComposerOption title="Celebration" remove={() => chooseType('text')}>
          <label>Occasion<select autoFocus name="celebration"><option>New role</option><option>Work anniversary</option><option>Milestone</option></select></label>
        </ComposerOption>}
        {type === 'poll' && <ComposerOption title="Poll" remove={() => chooseType('text')}>
          <label>Question<input autoFocus name="question" required maxLength={220} /></label>
          {Array.from({ length: options }, (_, index) => <label key={index}>Option {index + 1}
            <input name={`option-${index}`} maxLength={80} required /></label>)}
          <div className="compose-poll-actions">
            {options < 4 && <button type="button" className="text-link" onClick={() => setOptions(options + 1)}>Add option</button>}
            {options > 2 && <button type="button" className="text-link" onClick={() => setOptions(options - 1)}>Remove last option</button>}
          </div>
          <label>Poll duration<select name="days" defaultValue="3"><option value="1">1 day</option><option value="3">3 days</option>
            <option value="7">7 days</option><option value="14">14 days</option></select></label>
        </ComposerOption>}
        {linkOpen && <ComposerOption title="Link" remove={() => { setLinkOpen(false); setLink(''); more.current?.focus(); }}>
          <label>Link URL<input autoFocus name="link" type="url" maxLength={2048} placeholder="https://…"
            value={link} onChange={(event) => setLink(event.target.value)} /></label>
        </ComposerOption>}
        {mentionsOpen && <ComposerOption title="Mentions" remove={() => { setMentionsOpen(false); more.current?.focus(); }}>
          <label>Mention a member<select autoFocus name="mentionedMember"><option value="">No member mention</option>
            {dashboard.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
          <label>Mention a company<select name="mentionedCompany"><option value="">No company mention</option>
            {companies && 'data' in companies && companies.data.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
          </select></label>
          {companies && 'error' in companies && <p className="muted">Company names couldn’t be loaded.</p>}
        </ComposerOption>}
        {aiSource !== null && <AiDraftPanel task="post" label="Draft post with AI" source={aiSource}
          close={() => setAiSource(null)} apply={(value) => {
            const next = value.slice(0, 3000); setBodyText(next); editor?.commands.setContent(postDocument(next)); editor?.commands.focus('end');
          }} />}
        {later && <div className="compose-option">
          <div className="compose-option-heading"><strong>Schedule post</strong><button type="button" aria-label="Cancel scheduling"
            className="icon-btn" onClick={() => { setLater(false); schedule.current?.focus(); }}><X size={17} /></button></div>
          <label>Publish time <small>Your local time</small><input autoFocus name="publishAt" type="datetime-local" step="1" required /></label>
        </div>}
        {moreOpen && <div className="compose-options" role="group" aria-label="Post options">
          {tools.map(({ label, Icon, select }, index) => <button key={label} type="button" autoFocus={index === 0}
            className="compose-tool" onClick={select}><Icon size={18} />{label}</button>)}
        </div>}
      </div>
      <div className="compose-footer">
        {(localError || error) && <p className="dialog-error" role="alert">{localError || error}</p>}
        <div className="compose-toolbar">
          <div className="compose-tool-group">
            <button type="button" className="compose-tool" aria-label="Bold selected text" title="Bold selected text"
              aria-pressed={editor?.isActive('bold') ?? false} disabled={busy || !editor} onMouseDown={(event) => event.preventDefault()}
              onClick={makeBold}><Bold size={19} /><span>Bold</span></button>
            <button type="button" className="compose-tool" aria-label="Add emoji" title="Add emoji" aria-expanded={emojiOpen} disabled={busy}
              onClick={() => { setMoreOpen(false); setEmojiOpen(!emojiOpen); }}><Smile size={19} /><span>Emoji</span></button>
            <button type="button" className="compose-tool" aria-label="Add media" title="Add media" disabled={busy}
              onClick={() => { setMoreOpen(false); photoInput.current?.click(); }}><ImagePlus size={19} /><span>Media</span></button>
            <button type="button" ref={more} className="compose-tool" aria-label="More post options" title="More post options"
              aria-expanded={moreOpen} disabled={busy} onClick={() => setMoreOpen(!moreOpen)}>
              <Ellipsis size={20} /><span>More</span>
            </button>
          </div>
          <div className="compose-tool-group">
            <button type="button" className="compose-tool compose-close" aria-label="Close" title="Close" disabled={busy}
              onClick={close}><X size={18} /><span>Close</span></button>
            <button type="button" ref={schedule} className="compose-tool compose-schedule" aria-label="Schedule for later" title="Schedule for later"
              aria-expanded={later} disabled={busy} onClick={() => { setMoreOpen(false); setLater(!later); }}><Clock3 size={19} /></button>
            <button type="submit" className="button primary compose-submit" disabled={busy || !hasContent || !hasDestination}>
              {busy ? 'Saving…' : later ? 'Schedule post' : 'Post'}
            </button>
          </div>
        </div>
      </div>
    </form>
  </Dialog>;
}
