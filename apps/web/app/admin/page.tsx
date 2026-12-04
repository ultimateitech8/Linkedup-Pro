import Link from 'next/link';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Activity, Bell, BookOpen, BriefcaseBusiness, Building2, ClipboardList, FileCheck2, Megaphone, Search, ShieldCheck, Users, UserCog, Wallet, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { adminHref, adminNavGroups, adminSections, adminSignInHref, allowedAdminSections, isAdminSection, staffRoleLabels,
  type AdminPermission, type StaffRole } from '../admin-navigation';
import { AdminView } from '../admin-view';
import { Brand } from '../components';
import { ModerationView } from '../moderation-view';
import { single, type SearchParams } from '../public-data';
import { AdminSessionAction } from './session-action';
import { AnnouncementsView } from './announcements-view';
import { StaffView } from './staff-view';
import { OperationsView } from './operations-view';
import { AdminSidebar } from './sidebar';

export const metadata: Metadata = { title: 'Administration | Linkedup Pro', robots: { index: false, follow: false } };

type AdminAccess = { name:string;role:StaffRole;permissions:AdminPermission[];verification:'setup'|'verify'|'ready' };
const icons: Record<AdminPermission,LucideIcon> = {
  overview:Activity,review:FileCheck2,moderation:ShieldCheck,members:Users,companies:Building2,jobs:BriefcaseBusiness,
  learning:BookOpen,campaigns:Megaphone,subscriptions:Wallet,announcements:Bell,audit:ClipboardList,staff:UserCog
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
  const search = single(query.q).trim().slice(0,120);
  const caseFilters = Object.fromEntries(['source','kind','status','priority','age','assignee','sort'].flatMap((field) => {
    const value = single(query[field]);
    return value ? [[field,value]] : [];
  }));
  const caseKey = single(query.case);
  const destination = requested==='review' ? '/admin?'+new URLSearchParams({tab:'review',...caseFilters,...(caseKey ? {case:caseKey} : {})})
    : adminHref(requested,search);
  if (access==='sign-in') redirect(adminSignInHref(destination));
  if (access==='forbidden') return <AccessCard title="Staff access required">
    <p className="muted">Open Administration with an authorized Linkedup Pro account.</p>
    <div className="button-row"><Link className="button primary" href={adminSignInHref(destination)}>Staff sign in</Link>
      <a className="button secondary" href="/">Back to Linkedup Pro</a></div>
  </AccessCard>;
  if (access==='unavailable') return <AccessCard title="Administration is temporarily unavailable">
    <a className="button secondary" href={destination}>Try again</a>
  </AccessCard>;
  if (access.verification==='setup') return <AccessCard title="Set up two-step verification">
    <p className="muted">Create an authenticator setup in Settings to open the staff portal.</p>
    <div className="button-row"><Link className="button primary" href="/settings">Open account settings</Link>
      <AdminSessionAction label="Sign out" /></div>
  </AccessCard>;
  if (access.verification==='verify') return <AccessCard title="Verify this sign-in">
    <p className="muted">Sign in again with your password and an authenticator or recovery code to open Administration.</p>
    <AdminSessionAction label="Sign in with verification" destination={destination} />
  </AccessCard>;

  const navigation = allowedAdminSections(access.permissions);
  const active = requested==='search' || (requested && navigation.includes(requested)) ? requested : navigation[0];
  const standalone = active==='staff' ? <StaffView /> : active==='announcements' ? <AnnouncementsView /> : null;
  return <div className="admin-shell">
    <a className="admin-skip" href="#admin-content">Skip to administration content</a>
    <AdminHeader>
      <form className="admin-global-search" method="get" action="/admin" role="search">
        <input type="hidden" name="tab" value="search" />
        <Search size={17} aria-hidden="true" />
        <input name="q" type="search" minLength={2} maxLength={120} required aria-label="Search administration"
          placeholder="Find members, listings, courses…" defaultValue={active==='search' ? search : ''} />
        <button type="submit" className="button secondary compact">Search</button>
      </form>
      <div className="admin-top-actions">
        <div className="admin-staff-name"><strong>{access.name}</strong><small>{staffRoleLabels[access.role]}</small></div>
        <AdminSessionAction label="Sign out" />
      </div>
    </AdminHeader>
    <div className="admin-layout">
      <AdminSidebar key={active} active={adminSections[active]}><nav id="admin-section-nav" aria-label="Administration sections">
        {adminNavGroups.map(({ label,sections }) => {
          const allowed = sections.filter((section) => navigation.includes(section));
          return allowed.length>0 && <div className="admin-nav-group" key={label}><p>{label}</p>
            {allowed.map((section) => {
              const Icon = icons[section];
              return <Link key={section} href={adminHref(section)} aria-current={section===active ? 'page' : undefined}>
                <Icon size={18} aria-hidden="true" /><span>{adminSections[section]}</span></Link>;
            })}</div>;
        })}
      </nav></AdminSidebar>
      <main className="admin-main" id="admin-content" tabIndex={-1}>
        {active==='review' ? <><header className="page-intro"><h1>Operations queue</h1></header>
          <OperationsView key={destination} initial={caseFilters} initialCase={caseKey} /></> : active==='moderation' ? <ModerationView /> : active==='staff' || active==='announcements' ? <>
          <header className="page-intro"><h1>{adminSections[active]}</h1></header>{standalone}
        </> : <AdminView key={active+':'+search} permissions={access.permissions} tab={active} query={search} />}
      </main>
    </div>
  </div>;
}
