'use client';

import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { api } from './data';

export function OrganizationField({ label, name, initial = '', required = false }: {
  label: string; name: 'school' | 'company'; initial?: string; required?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [matches, setMatches] = useState<{ query: string; names: string[] }>();
  const [active, setActive] = useState(-1);
  const query = value.trim();
  const names = editing && query === matches?.query ? matches.names : [];
  const listId = `${id}-suggestions`;

  useEffect(() => {
    if (!editing || query.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({ q: query, limit: '6' });
      const options = { signal: controller.signal };
      try {
        const list = name === 'school' ? await api<string[]>(`onboarding/schools?${params}`, options) :
          (await api<{ items: { name: string }[] }>(`public/companies?${params}`, options)).items.map((item) => item.name);
        if (!controller.signal.aborted) setMatches({ query, names: [...new Set(list)] });
      } catch {
        if (!controller.signal.aborted) setMatches({ query, names: [] });
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [editing, name, query]);

  function choose(suggestion: string) {
    setValue(suggestion);
    setEditing(false);
    setActive(-1);
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (!names.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => event.key === 'ArrowDown' ? (index + 1) % names.length : (index <= 0 ? names.length - 1 : index - 1));
    } else if (event.key === 'Enter' && names[active]) {
      event.preventDefault();
      choose(names[active]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setEditing(false);
      setActive(-1);
    }
  }

  return <div className="setup-organization">
    <label htmlFor={id}>{label}{!required && <small> Optional</small>}</label>
    <input id={id} name={name} role="combobox" aria-autocomplete="list" aria-expanded={names.length > 0}
      aria-controls={names.length ? listId : undefined} aria-activedescendant={names[active] ? `${listId}-${active}` : undefined}
      aria-describedby={`${id}-hint`} autoComplete="off" maxLength={120} required={required} value={value}
      onFocus={() => setEditing(true)} onBlur={() => { setEditing(false); setActive(-1); }} onKeyDown={navigate}
      onChange={(event) => { setValue(event.currentTarget.value); setEditing(true); setActive(-1); }} />
    {names.length > 0 && <ul className="setup-suggestions" role="listbox" aria-label={`${label} suggestions`} id={listId}>
      {names.map((suggestion, index) => <li role="option" aria-selected={active === index} id={`${listId}-${index}`} key={suggestion}
        onPointerDown={(event) => event.preventDefault()} onClick={() => choose(suggestion)}>{suggestion}</li>)}
    </ul>}
    <p id={`${id}-hint`} className="field-hint">Choose a suggestion or enter the name.</p>
  </div>;
}

export function distinctSkills(values: string[]) {
  const seen = new Set<string>();
  return values.flatMap((value) => value.split(',')).map((value) => value.trim()).filter((value) => {
    const key = value.toLowerCase();
    if (!value || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function SkillField({ initial, starting }: { initial: string[]; starting: boolean }) {
  const id = useId();
  const input = `${id}-skill`;
  const [skills, setSkills] = useState(initial);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const full = skills.length === 3;

  function add() {
    if (!value.trim()) return;
    const next = distinctSkills([...skills, value]);
    if (next.length > 3) { setError('Add up to three skills.'); return; }
    if (next.some((skill) => skill.length > 50)) { setError('Use up to 50 characters per skill.'); return; }
    setSkills(next);
    setValue('');
    setError('');
  }

  return <div className="setup-skills">
    <label htmlFor={input}>Skills <small>{starting ? 'Add 2–3' : 'Optional, up to 3'}</small></label>
    <div className="setup-skill-input">
      <input id={input} name="skillDraft" value={value} maxLength={160} placeholder="e.g. User research" disabled={full}
        onChange={(event) => { setValue(event.currentTarget.value); setError(''); }} onKeyDown={(event) => {
          if ((event.key === 'Enter' || event.key === ',') && value.trim() && !event.nativeEvent.isComposing) {
            event.preventDefault(); add();
          }
        }} />
      <button type="button" className="button secondary" disabled={full || !value.trim()} onClick={add}><Plus size={16} /> Add</button>
    </div>
    {!!skills.length && <ul className="setup-skill-list" aria-label="Added skills">
      {skills.map((skill) => <li key={skill}><span>{skill}</span>
        <button type="button" aria-label={`Remove ${skill}`} onClick={() => { setSkills(skills.filter((value) => value !== skill)); setError(''); }}><X size={15} /></button>
        <input type="hidden" name="skill" value={skill} />
      </li>)}
    </ul>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
