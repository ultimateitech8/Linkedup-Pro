'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { onboardingHref } from './public-data';
import { legacyWorkspaceHref } from './workspace-routes';

export function LegacyWorkspaceRedirect({ member, onboarding }: { member: boolean; onboarding: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const open = () => {
      const { hash, search } = window.location;
      const target = legacyWorkspaceHref(hash, search);
      if (target) router.replace(onboarding ? onboardingHref(target) : target);
      else if (member) router.replace(onboarding ? onboardingHref() : '/feed');
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, [member, onboarding, router]);
  return member ? <p className="initial-screen" role="status">Opening your workspace…</p> : null;
}
