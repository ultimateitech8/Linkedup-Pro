'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown, Menu } from 'lucide-react';

export function AdminSidebar({ active, children }: { active:string;children:ReactNode }) {
  const [open,setOpen] = useState(false);
  return <aside className="admin-sidebar" data-open={open}>
    <button type="button" className="admin-nav-toggle" aria-controls="admin-section-nav" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Menu size={17} aria-hidden="true" /><span>Administration menu</span><small>{active}</small><ChevronDown size={16} aria-hidden="true" />
    </button>
    {children}
  </aside>;
}
