'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Ellipsis, Flag, Globe2, Link2, MessageSquare, ShieldCheck } from 'lucide-react';
import { companyPath, signInHref } from './public-data';
import { ReportForm } from './platform-report';
import { CompanyClaimDialog } from './company-claim';

export function CompanyPageActions({ id, slug, website, member, canReport = true, reportIntent = false, claimIntent = false, cta }: {
  id: number; slug?: string; website?: string | null; member: boolean; canReport?: boolean; reportIntent?: boolean;
  claimIntent?: boolean; cta?: { label: string; url: string };
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [reporting, setReporting] = useState(canReport && reportIntent);
  const [claiming, setClaiming] = useState(canReport && claimIntent);
  const [status, setStatus] = useState('');
  const path = companyPath(id,slug);
  const messagePath = `${path}?tab=messages&intent=message`;

  useEffect(() => {
    function onOutside(event: PointerEvent) {
      if (event.target instanceof Node && menu.current?.open && !menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener('pointerdown',onOutside);
    return () => document.removeEventListener('pointerdown',onOutside);
  }, []);

  function closeMenu() { if (menu.current) menu.current.open = false; }
  function closeReport() {
    setReporting(false);
    window.requestAnimationFrame(() => menu.current?.querySelector('summary')?.focus());
  }

  async function copyLink() {
    closeMenu();
    menu.current?.querySelector('summary')?.focus();
    try {
      await navigator.clipboard.writeText(new URL(path,window.location.origin).href);
      setStatus('Link copied.');
    } catch { setStatus('Copy the page address from your browser to share it.'); }
  }

  return <>
    <details ref={menu} className="post-menu company-actions-menu" onKeyDown={(event) => {
      if (event.key === 'Escape' && event.currentTarget.open) {
        event.preventDefault(); closeMenu(); event.currentTarget.querySelector('summary')?.focus();
      }
    }}>
      <summary className="button secondary" aria-label="More company actions" title="More company actions"><Ellipsis size={20} /></summary>
      <div className="menu-panel">
        <Link href={member ? messagePath : signInHref(messagePath)} onClick={closeMenu}><MessageSquare size={16} /> Message company</Link>
        {cta && <a href={cta.url} target="_blank" rel="noopener noreferrer" onClick={closeMenu}><Globe2 size={16} /> {cta.label}</a>}
        <button type="button" onClick={() => void copyLink()}><Link2 size={16} /> Copy link</button>
        {canReport && (member ? <button type="button" onClick={() => { closeMenu(); setClaiming(true); }}><ShieldCheck size={16} /> Claim this company</button> :
          <Link href={signInHref(`${path}?intent=claim`)} onClick={closeMenu}><ShieldCheck size={16} /> Claim this company</Link>)}
        {canReport && (member ? <button type="button" onClick={() => { closeMenu(); setReporting(true); }}><Flag size={16} /> Report page</button> :
          <Link href={signInHref(`${path}?intent=report`)} onClick={closeMenu}><Flag size={16} /> Report page</Link>)}
      </div>
    </details>
    {status && <p className="form-status company-actions-status" role="status">{status}</p>}
    {claiming && <CompanyClaimDialog companyId={id} website={website} close={() => {
      setClaiming(false); window.requestAnimationFrame(() => menu.current?.querySelector('summary')?.focus());
    }} />}
    {reporting && <ReportForm label="Report company" path={`reports/company/${id}`} close={closeReport} done={() => {
      closeReport(); setStatus('Report submitted.');
    }} />}
  </>;
}
