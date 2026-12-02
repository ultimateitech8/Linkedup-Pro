import Link from 'next/link';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Activity, ClipboardList, FileCheck2, Megaphone, ShieldCheck, Users, Wallet, BriefcaseBusiness, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { adminHref, adminSections, allowedAdminSections, isAdminSection, type AdminSection } from '../admin-navigation';
import { AdminView } from '../admin-view';
import { Brand } from '../components';
import { ModerationView } from '../moderation-view';
import { signInHref, single, type SearchParams } from '../public-data';
import { AdminSessionAction } from './session-action';

export const metadata: Metadata = { title: 'Administration | Linkedup Pro', robots: { index: false, follow: false } };

type AdminAccess = { name: string; full: boolean; verification: 'setup'|'verify'|'ready'; demoSetupPassword?: string };
const icons: Record<AdminSection,LucideIcon> = {
  overview: Activity,review: FileCheck2,moderation: ShieldCheck,members: Users,jobs: BriefcaseBusiness,
  campaigns: Megaphone,subscriptions: Wallet,audit: ClipboardList
};

async function loadAccess() {
  try {
    const base = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';
    const cookie = (await headers()).get('cookie');
    const response = await fetch(base+'/api/admin/access',{ cache: 'no-store', signal: AbortSignal.timeout(5000),
      headers: cookie ? { cookie } : undefined });
    if (response.status===401) return 'sign-in' as const;
    if (response.status===403) return 'forbidden' as const;
    if (!response.ok) return 'unavailable' as const;
    return await response.json() as AdminAccess;
  } catch {
    return 'unavailable' as const;
  }
}

function AdminHeader({ children }: { children?: ReactNode }) {
  return <header className="admin-topbar">
    <a href="/admin" aria-label="Administration home" className="admin-brand"><Brand /><span>Administration</span></a>
    {children}
  </header>;
}

function AccessCard({ title,children }: { title: string; children: ReactNode }) {
  return <div className="admin-shell"><AdminHeader />
    <main className="admin-gate"><section className="card content-card">
      <span className="tile-icon"><ShieldCheck size={21} /></span><h1>{title}</h1>{children}
    </section></main>
  </div>;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [query,access] = await Promise.all([searchParams,loadAccess()]);
  const section = single(query.tab);
  const requested = isAdminSection(section) ? section : undefined;
  const destination = adminHref(requested);
  if (access==='sign-in') redirect(signInHref(destination));
  if (access==='forbidden') return <AccessCard title="Staff access required">
    <p className="muted">Open Administration with an authorized Linkedup Pro account.</p>
    <a className="button secondary" href="/">Back to Linkedup Pro</a>
  </AccessCard>;
  if (access==='unavailable') return <AccessCard title="Administration is temporarily unavailable">
    <a className="button secondary" href={destination}>Try again</a>
  </AccessCard>;
  if (access.verification==='setup') return <AccessCard title="Set up two-step verification">
    <p className="muted">Create an authenticator setup in Settings to open the staff portal.</p>
    {access.demoSetupPassword && <p className="muted">Demo password <code>{access.demoSetupPassword}</code></p>}
    <div className="button-row"><Link className="button primary" href="/settings">Open account settings</Link>
      <AdminSessionAction label="Sign out" /></div>
  </AccessCard>;
  if (access.verification==='verify') return <AccessCard title="Verify this sign-in">
    <p className="muted">Sign in again with your password and an authenticator or recovery code to open Administration.</p>
    <AdminSessionAction label="Sign in with verification" destination={destination} />
  </AccessCard>;

  const navigation = allowedAdminSections(access.full);
  const active = requested && navigation.includes(requested) ? requested : navigation[0];
  return <div className="admin-shell">
    <a className="admin-skip" href="#admin-content">Skip to administration content</a>
    <AdminHeader><div className="admin-top-actions">
      <span className="admin-staff-name">{access.name}</span>
      <a className="button secondary compact admin-back" href="/">Member app</a>
      <AdminSessionAction label="Sign out" />
    </div></AdminHeader>
    <div className="admin-layout">
      <aside className="admin-sidebar"><nav aria-label="Administration sections">
        {navigation.map((section) => {
          const Icon = icons[section];
          return <a key={section} href={adminHref(section)} aria-current={section===active ? 'page' : undefined}>
            <Icon size={18} /><span>{adminSections[section]}</span></a>;
        })}
      </nav></aside>
      <main className="admin-main" id="admin-content" tabIndex={-1}>
        {active==='moderation' ? <ModerationView /> : <AdminView key={active} full={access.full} tab={active} />}
      </main>
    </div>
  </div>;
}
