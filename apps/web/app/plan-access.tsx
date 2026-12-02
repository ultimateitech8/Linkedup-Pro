import Link from 'next/link';
import type { ReactNode } from 'react';
import { Gem } from 'lucide-react';

export const comparePlansHref = '/billing?tab=compare';

export function PlanNotice({ children }: { children: ReactNode }) {
  return <div className="card plan-notice">
    <Gem size={18} aria-hidden="true" />
    <p>{children}</p>
    <Link className="text-link" href={comparePlansHref}>Compare plans</Link>
  </div>;
}
