'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, BriefcaseBusiness, Check, FolderOpen, UsersRound, UserRoundPlus } from 'lucide-react';
import { useApiResource } from './api-resource';
import { Brand } from './components';
import { api, type OnboardingStatus } from './data';
import { distinctSkills, OrganizationField, SkillField } from './onboarding-fields';

const careerStages = {
  employed: 'Currently working', student: 'Student', 'self-employed': 'Freelancer / Self-employed',
  'between-jobs': 'Between jobs', 'starting-career': 'Starting my career'
} as const;
const goals = [
  { id: 'jobs', label: 'Find a job', detail: 'Explore roles matched to your profile.', icon: BriefcaseBusiness, path: '/jobs?tab=recommended' },
  { id: 'hiring', label: 'Hire talent', detail: 'Set up a company page and start hiring.', icon: UserRoundPlus, path: '/companies' },
  { id: 'network', label: 'Grow my network', detail: 'Discover people to connect with.', icon: UsersRound, path: '/network' },
  { id: 'portfolio', label: 'Showcase my work', detail: 'Publish your first project on your profile.', icon: FolderOpen, path: '/profile' }
] as const;
type Goal = typeof goals[number]['id'];
type CareerStage = keyof typeof careerStages;
type Details = {
  status: CareerStage; location: string; skills: string[]; title?: string; company?: string;
  startMonth?: string | null; school?: string; course?: string; graduationYear?: number; category?: string; targetRole?: string;
};
type Progress = { status: OnboardingStatus; details: Details | null; goal: Goal | null };

function destination(returnTo: string, goal?: Goal | null) {
  return returnTo !== '/' ? returnTo : goals.find((option) => option.id === goal)?.path ?? '/feed';
}

function ProfessionalFields({ stage, saved }: { stage: CareerStage; saved?: Details }) {
  const starting = stage === 'starting-career';
  return <div className="setup-detail-fields">
    {stage === 'employed' && <>
      <label>Current designation<input name="title" autoComplete="organization-title" maxLength={120} required defaultValue={saved?.title} placeholder="e.g. Product Designer" /></label>
      <OrganizationField label="Company" name="company" required initial={saved?.company} />
      <label>Joining month <small>Optional</small><input type="month" name="startMonth" defaultValue={saved?.startMonth ?? ''} placeholder="YYYY-MM" /></label>
    </>}
    {stage === 'student' && <>
      <OrganizationField label="College or university" name="school" required initial={saved?.school} />
      <label>Course<input name="course" maxLength={120} required defaultValue={saved?.course} placeholder="e.g. BSc Computer Science" /></label>
      <label>Expected graduation year<input type="number" inputMode="numeric" name="graduationYear" min={1900} max={2100} step={1}
        required defaultValue={saved?.graduationYear} placeholder="YYYY" /></label>
    </>}
    {stage === 'self-employed' && <>
      <label>Professional title<input name="title" autoComplete="organization-title" maxLength={120} required defaultValue={saved?.title} /></label>
      <label>Work category<input name="category" maxLength={120} required defaultValue={saved?.category} placeholder="e.g. Graphic design" /></label>
      <OrganizationField label="Business name" name="company" initial={saved?.company} />
    </>}
    {(stage === 'between-jobs' || starting) && <label>Target role<input name="targetRole" maxLength={120} required
      defaultValue={saved?.targetRole} placeholder="e.g. Frontend Developer" /></label>}
    {stage === 'between-jobs' && <>
      <label>Previous designation <small>Optional</small><input name="title" maxLength={120} defaultValue={saved?.title} /></label>
      <OrganizationField label="Previous company" name="company" initial={saved?.company} />
    </>}
    <label>Location <small>Optional</small><input name="location" maxLength={100} defaultValue={saved?.location} placeholder="City or region" /></label>
    <SkillField initial={saved?.skills ?? []} starting={starting} />
  </div>;
}

function OnboardingWizard({ progress, returnTo }: { progress: Progress; returnTo: string }) {
  const [saved, setSaved] = useState(progress.details);
  const [stage, setStage] = useState<CareerStage | ''>(progress.details?.status ?? '');
  const [step, setStep] = useState<'details' | 'goal'>(progress.details ? 'goal' : 'details');
  const [goal, setGoal] = useState<Goal | ''>(progress.goal ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const detailsStep = step === 'details';
  const returningToJob = /^\/jobs\/\d+/.test(returnTo);

  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  async function update(action: 'details' | 'finish' | 'defer', fields = {}) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<Progress>('onboarding', { method: 'PATCH', body: JSON.stringify({ action, ...fields }) });
      if (result.status === 'complete' || action === 'defer') {
        window.location.replace(destination(returnTo, result.goal));
      } else {
        setSaved(result.details);
        setStep('goal');
      }
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detailsStep) {
      if (goal) void update('finish', { goal });
      return;
    }
    if (!stage) return;
    const form = new FormData(event.currentTarget);
    const skills = distinctSkills([...form.getAll('skill').map(String), String(form.get('skillDraft') ?? '')]);
    form.delete('skill');
    form.delete('skillDraft');
    const entries = Object.fromEntries(form);
    void update('details', { details: {
      ...entries, status: stage, skills, startMonth: entries.startMonth || null,
      graduationYear: entries.graduationYear ? Number(entries.graduationYear) : undefined
    } });
  }

  return <>
    <ol className="setup-progress" aria-label="Registration progress">
      <li className="setup-done"><span><Check size={14} /></span>Account</li>
      <li aria-current={detailsStep ? 'step' : undefined} className={detailsStep ? '' : 'setup-done'}>
        <span>{detailsStep ? '2' : <Check size={14} />}</span>Professional details
      </li>
      <li aria-current={!detailsStep ? 'step' : undefined}><span>3</span>Your goal</li>
    </ol>
    <div className="setup-heading">
      <h1 tabIndex={-1} ref={heading}>{detailsStep ? 'Add your professional details' : 'What brings you here?'}</h1>
      <p className="muted">{detailsStep ? 'Tell us a bit about what you do. You can edit these details on your profile later.' :
        'Choose what you want to do first on Linkedup Pro.'}</p>
    </div>
    <form className="field-form setup-form" onSubmit={submit} key={step}>
      {detailsStep ? <>
        <label>Current situation<select value={stage} disabled={busy} required onChange={(event) => {
          setStage(event.target.value as CareerStage | ''); setError('');
        }}>
          <option value="" disabled>Select your current situation</option>
          {Object.entries(careerStages).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        {stage && <ProfessionalFields key={stage} stage={stage} saved={saved?.status === stage ? saved : undefined} />}
      </> : <fieldset className="setup-goals" disabled={busy}>
        <legend className="sr-only">Choose your goal</legend>
        {goals.map(({ id, label, detail, icon: Icon }) => <label className="setup-goal" key={id}>
          <input type="radio" name="goal" value={id} checked={goal === id} required onChange={() => setGoal(id)} />
          <span className="setup-goal-icon"><Icon size={20} /></span>
          <strong>{label}</strong><span className="setup-goal-description">{detail}</span>
        </label>)}
      </fieldset>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="setup-actions">
        {!detailsStep && <button className="button secondary" disabled={busy} type="button" onClick={() => { setError(''); setStep('details'); }}>
          <ArrowLeft size={17} /> Back</button>}
        <button className="text-link setup-skip" type="button" disabled={busy} onClick={() => void update('defer')}>
          {returningToJob ? 'Skip and return to job' : 'Set up later'}
        </button>
        <button className="button primary" type="submit" disabled={busy || (detailsStep ? !stage : !goal)}>
          {busy ? 'Saving…' : detailsStep ? 'Continue' : 'Finish setup'} <ArrowRight size={17} />
        </button>
      </div>
    </form>
  </>;
}

export function OnboardingScreen({ returnTo }: { returnTo: string }) {
  const { snapshot, refresh } = useApiResource<Progress>('onboarding');
  return <main className="auth-page onboarding-page"><div className="onboarding-wrap">
    <Brand />
    <section className="card onboarding-card" aria-label="Professional setup">
      {!snapshot ? <p className="muted" role="status">Loading setup…</p> : 'error' in snapshot ? <>
        <h1>We couldn’t load setup</h1><p className="form-error" role="alert">{snapshot.error}</p>
        <button type="button" className="button secondary" onClick={refresh}>Try again</button>
      </> : snapshot.data.status === 'complete' ? <>
        <h1>Your profile setup is complete</h1>
        <a className="button primary" href={destination(returnTo, snapshot.data.goal)}>Continue</a>
      </> : <OnboardingWizard progress={snapshot.data} returnTo={returnTo} />}
    </section>
  </div></main>;
}
