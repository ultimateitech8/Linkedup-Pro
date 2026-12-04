'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Archive, ArchiveRestore, Bell, BellOff, Ellipsis, Trash2 } from 'lucide-react';
import { Dialog } from './components';
import { useApiMutation } from './api-resource';

export type ChatPreferences = { archived?: boolean; muted?: boolean };

export function ChatActions({ archived, muted, disabled, change, remove, children }: {
  archived: boolean; muted: boolean; disabled?: boolean; change: (preferences: ChatPreferences) => void;
  remove: () => void; children?: ReactNode;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);

  function choose(action?: () => void) {
    if (menu.current) menu.current.open = false;
    trigger.current?.focus();
    action?.();
  }

  return <details className="post-menu thread-actions" ref={menu} onKeyDown={(event) => {
    if (event.key === 'Escape' && menu.current?.open) {
      event.stopPropagation(); choose();
    }
  }}>
    <summary className="icon-btn" ref={trigger} title="Conversation settings" aria-label="Conversation settings"><Ellipsis size={20} /></summary>
    <div className="menu-panel">
      {children}
      <button type="button" disabled={disabled} onClick={() => choose(() => change({ archived: !archived }))}>
        {archived ? <ArchiveRestore size={16} /> : <Archive size={16} />} {archived ? 'Unarchive chat' : 'Archive chat'}
      </button>
      <button type="button" disabled={disabled} onClick={() => choose(() => change({ muted: !muted }))}>
        {muted ? <Bell size={16} /> : <BellOff size={16} />} {muted ? 'Unmute chat' : 'Mute chat'}
      </button>
      <button type="button" className="chat-delete-action" disabled={disabled} onClick={() => choose(remove)}><Trash2 size={16} /> Delete chat</button>
    </div>
  </details>;
}

export function DeleteChatDialog({ threadId, close, deleted }: { threadId: number; close: () => void; deleted: (clearedThrough: number) => void }) {
  const { busy, error, save } = useApiMutation();
  const cancel = useRef<HTMLButtonElement>(null);
  async function remove() {
    const result = await save<{ clearedThrough: number }>(`inbox/threads/${threadId}`, {}, 'DELETE');
    if (result) deleted(result.clearedThrough);
  }
  return <Dialog title="Delete chat?" close={() => { if (!busy) close(); }} error={error} initialFocus={cancel}>
    <p className="muted">This clears your chat history. Other participants keep their copy. New messages will appear in your inbox.</p>
    <div className="dialog-footer">
      <button ref={cancel} type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button>
      <button type="button" className="button primary chat-delete-button" disabled={busy} onClick={() => void remove()}>
        {busy ? 'Deleting…' : 'Delete chat'}
      </button>
    </div>
  </Dialog>;
}
