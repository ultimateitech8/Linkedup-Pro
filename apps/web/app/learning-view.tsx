'use client';

import { ReportAction } from './platform-report';
import Link from 'next/link';
import { usePathname,useRouter,useSearchParams } from 'next/navigation';
import { useEffect,useRef,useState,type FormEvent,type RefObject } from 'react';
import { ArrowLeft, ArrowRight, Award, BookOpen, Bookmark, Check, CircleCheck, CirclePlay, ClipboardCheck, FolderOpen, GraduationCap,
  Layers3, LockKeyhole, Play, Plus, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useApiMutation,useApiResource } from './api-resource';
import { Dialog,Empty } from './components';
import { FilterTabs } from './views';
import { comparePlansHref } from './plan-access';
import { CopyPublicLink } from './public-actions';
import { categories,certificateHref,courseHref,issueDate,languages,lessonHref,levels,pathHref,verificationHref,type Catalog,type Certificate,
  type CertificateDetail,type Course,type CourseDetail,type LearningHome,type LearningPath } from './learning-data';
import { CourseForm,PathForm } from './learning-forms';
import { ExerciseFiles,LessonView } from './learning-classroom';
import { LearningPlayer,SampleLessonVideo } from './learning-player';
import { CourseAssessment,InstructorAnalytics } from './learning-assessment';
import { CourseCommunity,LearningGoal,LearningTraining,ProjectWorkspace } from './learning-workspaces';
import type { Me } from './data';

export function Progress({ total, completed, label = 'Course progress' }: { total:number;completed:number;label?:string }) {
  return <div className="learning-progress"><progress value={completed} max={Math.max(1,total)} aria-label={label} />
    <span>{completed} of {total} complete</span></div>;
}

function CourseCard({ course }: { course:Course }) {
  return <article className="card learning-card learning-catalog-card">
    <div className="learning-course-cover" data-category={course.category} aria-hidden="true">
      {course.coverUrl && <img src={course.coverUrl} alt="" loading="lazy" onError={(event) => { event.currentTarget.hidden=true; }} />}
      <Layers3 size={31} /><span>{course.category}</span>
    </div>
    <div className="learning-course-content">
      <div className="learning-card-heading">
        <span>{course.level} · {course.language}</span>
        {course.premiumOnly && <span className="status violet">Premium</span>}
        {!course.publishedAt && <span className="status">Draft</span>}
        {course.saved && <Bookmark size={15} aria-label="Saved" />}
      </div>
      <h2><Link href={courseHref(course.id)}>{course.title}</Link></h2>
      <p>{course.description}</p>
      <p className="learning-meta">{course.instructor} · {course.minutes} min</p>
      {course.recommendation && !course.enrolled && <small className="learning-recommendation"><Sparkles size={13} /> {course.recommendation}</small>}
      {course.completedAt ? <span className="status green"><Check size={14} /> Completed</span> :
        course.enrolled && <Progress total={course.lessonCount} completed={course.completedLessons?.length ?? 0} />}
    </div>
  </article>;
}

function PathCard({ path }: { path:LearningPath }) {
  return <article className="card learning-card learning-path-card">
    <div className="learning-card-heading"><Layers3 size={18} /><span>{path.targetRole || 'Learning path'}</span>
      {path.followed && <span className="status violet">Following</span>}</div>
    <h2><Link href={pathHref(path.id)}>{path.title}</Link></h2>
    <p>{path.description}</p>
    <Progress total={path.courses.length} completed={path.courses.filter((course) => course.completed).length} label="Path progress" />
  </article>;
}

const tabs = { explore:'Explore',mine:'My learning',saved:'Saved courses',paths:'Learning paths',training:'Training',studio:'Instructor Studio' } as const;
type Tab = keyof typeof tabs;

function LearningCatalog({ member }: { member:Me }) {
  const router = useRouter();
  const query = useSearchParams();
  const requested = query.get('tab') ?? 'explore';
  const tab = (Object.hasOwn(tabs,requested) && (requested!=='studio' || member.isLearningInstructor) ? requested : 'explore') as Tab;
  const [panel,setPanel] = useState<'course' | 'path'>();
  const [pathSearch,setPathSearch] = useState('');
  const [status,setStatus] = useState('');
  const [filters,setFilters] = useState('');
  const [showFilters,setShowFilters] = useState(false);
  const [offset,setOffset] = useState(0);
  const home = useApiResource<LearningHome>('learning/home');
  const paths = useApiResource<LearningPath[]>('learning/paths');
  const settings = new URLSearchParams(tab==='explore' ? filters : '');
  settings.set('view',tab);
  settings.set('offset',String(offset));
  settings.set('status',tab==='mine' ? status : '');
  const courses = useApiResource<Catalog>(tab==='paths' || tab==='training' ? null : 'learning/catalog?'+settings);
  const options = useApiResource<{ id:number; title:string }[]>(panel==='path' ? 'learning/path-options' : null);
  const summary = home.snapshot && 'data' in home.snapshot ? home.snapshot.data : undefined;
  const learningPaths = paths.snapshot && 'data' in paths.snapshot ? paths.snapshot.data : [];
  const matchingPaths = learningPaths.filter((item) =>
    [item.title,item.targetRole,item.description,...item.courses.map(({ title }) => title)].join(' ').toLowerCase().includes(pathSearch.trim().toLowerCase()));
  const catalog = courses.snapshot && 'data' in courses.snapshot ? courses.snapshot.data : undefined;
  const activeFilters = [...new URLSearchParams(filters)].filter(([key,value]) => key!=='q' && value).length;
  const recommended = tab==='explore' && !offset && ![...new URLSearchParams(filters).values()].some(Boolean)
    ? (catalog?.courses ?? []).filter((course) => course.recommendation && !course.enrolled).slice(0,3) : [];
  const visibleTabs = Object.keys(tabs).filter((key) => key!=='studio' || member.isLearningInstructor) as Tab[];

  function changeTab(label:string) {
    const next = visibleTabs.find((key) => tabs[key]===label) ?? 'explore';
    setOffset(0);setPanel(undefined);
    router.push(next==='explore' ? '/learning' : '/learning?tab='+next,{ scroll:false });
  }
  function applyFilters(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setOffset(0);
    setFilters(new URLSearchParams([...fields].map(([key,value]) => [key,String(value)])).toString());
  }

  return <div className="learning learning-hub">
    <header className="learning-banner learning-dashboard-banner">
      <div><h1>Learning</h1><p>Build the skills for your next role.</p>
        {summary?.resume && <div className="learning-resume">
          <div><strong>{summary.resume.title}</strong>
            <small>{summary.resume.assessment ? 'Course assessment' : summary.resume.lessonTitle ?? 'Start the first lesson'}</small></div>
          <Link className="button feature-button" href={summary.resume.assessment ? courseHref(summary.resume.courseId)+'?focus=assessment#course-assessment'
            : summary.resume.lesson ? lessonHref(summary.resume.courseId,summary.resume.lesson) : courseHref(summary.resume.courseId)}>
            <CirclePlay size={17} /> Continue learning</Link>
        </div>}</div>
      <GraduationCap className="learning-banner-icon" size={104} strokeWidth={1.1} aria-hidden="true" />
    </header>
    <FilterTabs values={visibleTabs.map((key) => tabs[key])} current={tabs[tab]} change={changeTab} />
    {(tab==='explore' || tab==='mine') && summary?.pathMilestone && <section className="card content-card learning-milestone">
      <div><h2>{summary.pathMilestone.followed ? 'Next in your path' : 'Path for your career goal'}</h2>
        <Link className="text-link" href={pathHref(summary.pathMilestone.id)}>{summary.pathMilestone.title}</Link>
        <Progress label="Path progress" completed={summary.pathMilestone.completed} total={summary.pathMilestone.total} /></div>
      <Link className="button secondary" href={courseHref(summary.pathMilestone.courseId)}>
        {summary.pathMilestone.courseTitle}<ArrowRight size={16} /></Link>
    </section>}
    {tab==='explore' && <form className="card content-card learning-discover-filters" onSubmit={applyFilters}>
      <div className="learning-search-row">
        <label><span className="sr-only">Search courses</span><input type="search" name="q" maxLength={120} placeholder="Title, instructor or skill" /></label>
        <button className="button secondary" type="button" aria-expanded={showFilters} aria-controls="learning-advanced-filters"
          onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal size={16} /> Filters{activeFilters ? ' ('+activeFilters+')' : ''}</button>
        <button className="button primary"><Search size={17} /> Search</button>
      </div>
      <div className="learning-filter-options" id="learning-advanced-filters" hidden={!showFilters}>
        <label>Skill<input name="skill" maxLength={50} placeholder="e.g. React" /></label>
        <label>Category<select name="category"><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Level<select name="level"><option value="">Any level</option>{levels.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Duration<select name="duration"><option value="">Any duration</option><option value="short">30 min or less</option>
          <option value="medium">31–90 min</option><option value="long">Over 90 min</option></select></label>
        <label>Language<select name="language"><option value="">Any language</option>{languages.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Access<select name="access"><option value="">All courses</option><option value="free">Free</option><option value="premium">Premium</option></select></label>
        <button className="text-link" type="button" onClick={(event) => { event.currentTarget.form?.reset();setFilters('');setOffset(0); }}>Clear filters</button>
      </div>
    </form>}
    {tab==='mine' && <>
      {summary && <LearningGoal data={summary} refresh={home.refresh} />}
      <label className="learning-status-filter">Course progress <select value={status} onChange={(event) => { setStatus(event.target.value);setOffset(0); }}>
        <option value="">All enrolled courses</option><option value="in-progress">In progress</option><option value="completed">Completed</option>
      </select></label>
      {learningPaths.some((path) => path.followed) && <section className="learning-section"><h2>Paths you follow</h2>
        <div className="learning-path-grid">{learningPaths.filter((path) => path.followed).map((path) => <PathCard key={path.id} path={path} />)}</div></section>}
    </>}
    {tab==='studio' && <>
      <div className="section-heading learning-studio-heading"><h2>Your courses</h2><div className="learning-actions">
        <button className="button secondary" onClick={() => setPanel(panel==='path' ? undefined : 'path')}>Create learning path</button>
        <button className="button primary" onClick={() => setPanel(panel==='course' ? undefined : 'course')}><Plus size={17} /> Create course</button>
      </div></div>
      {panel==='course' && <CourseForm hostedVideoAvailable={summary?.hostedVideoAvailable} close={() => setPanel(undefined)} saved={() => {
        setPanel(undefined);courses.refresh();
      }} />}
      {panel==='path' && (options.snapshot && 'data' in options.snapshot ?
        (options.snapshot.data.length>1 ? <PathForm courses={options.snapshot.data} close={() => setPanel(undefined)} published={() => {
          setPanel(undefined);paths.refresh();changeTab('Learning paths');
        }} /> : <Empty title="Publish at least two courses to create a path" />) :
        <p role="status">{options.snapshot && 'error' in options.snapshot ? options.snapshot.error : 'Loading published courses…'}</p>)}
    </>}
    {tab==='paths' && <>
      <label className="learning-status-filter">Search learning paths
        <input type="search" value={pathSearch} onChange={(event) => setPathSearch(event.target.value)} placeholder="Role, title or course" /></label>
      {!paths.snapshot && <p className="muted" role="status">Loading learning paths…</p>}
      {paths.snapshot && 'error' in paths.snapshot && <p role="alert">{paths.snapshot.error}</p>}
      {paths.snapshot && 'data' in paths.snapshot && (matchingPaths.length ? <div className="learning-path-grid">
        {matchingPaths.map((path) => <PathCard key={path.id} path={path} />)}</div> :
        <Empty title={pathSearch.trim() ? 'No learning paths match your search' : 'No learning paths yet'} />)}
    </>}
    {tab==='training' && <LearningTraining paths={learningPaths} />}
    {recommended.length>0 && <section className="learning-section">
      <h2><Sparkles size={19} /> Recommended for you</h2>
      <div className="learning-grid">{recommended.map((course) => <CourseCard key={course.id} course={course} />)}</div>
    </section>}
    {tab!=='paths' && tab!=='training' && <>
      {!courses.snapshot && <p className="muted" role="status">Loading courses…</p>}
      {courses.snapshot && 'error' in courses.snapshot && <div className="card content-card learning-state">
        <p role="alert">{courses.snapshot.error}</p><button className="button secondary" onClick={courses.refresh}>Try again</button></div>}
      {catalog && (catalog.courses.length ? <section className="learning-section">
        {tab==='explore' && <h2>{[...new URLSearchParams(filters).values()].some(Boolean) ? 'Search results' : 'Explore courses'}</h2>}
        <div className="learning-grid">{catalog.courses.filter((course) => !recommended.includes(course)).map((course) =>
          <CourseCard key={course.id} course={course} />)}</div></section> : !panel && <Empty title="No courses to show" />)}
      {(offset>0 || catalog?.next!=null) && <div className="button-row learning-paging">
        <button className="button secondary compact" disabled={offset===0} onClick={() => setOffset(Math.max(0,offset-16))}>Previous</button>
        <button className="button secondary compact" disabled={catalog?.next==null} onClick={() => setOffset(catalog?.next ?? offset)}>Next</button>
      </div>}
    </>}
  </div>;
}

function CourseArtwork({ course,open,trigger }: { course:CourseDetail; open?:()=>void; trigger:RefObject<HTMLButtonElement | null> }) {
  const designArtwork = course.skills.some((skill) => ['figma','product design','user research'].includes(skill.toLowerCase()));
  const image = course.coverUrl || (designArtwork ? '/learning/prototype-course-cover.webp' : undefined);
  const artwork = <>
    <BookOpen className="learning-course-artwork-icon" size={76} strokeWidth={1.15} aria-hidden="true" />
    {image && <img src={image} alt="" onError={(event) => { event.currentTarget.hidden=true; }} />}
  </>;
  if (!open) return <div className="learning-course-artwork" data-category={course.category} aria-hidden="true">{artwork}</div>;
  return <button type="button" ref={trigger} className="learning-course-artwork learning-course-preview" data-category={course.category}
    onClick={open} aria-haspopup="dialog">
    {artwork}
    <span className="learning-course-preview-label"><span><Play size={22} fill="currentColor" aria-hidden="true" /></span>Play course preview</span>
  </button>;
}

function ViewCourse({ id }: { id:number }) {
  const router = useRouter();
  const query = useSearchParams();
  const queryKey = query.toString();
  const requestedLesson = positive(query.get('lesson'));
  const [selection,setSelection] = useState<{ number:number; query:string; focus:boolean; afterEnroll?:boolean }>();
  const current = selection?.query===queryKey ? selection : undefined;
  const selected = current?.number ?? requestedLesson;
  const [edit,setEdit] = useState(false);
  const [preview,setPreview] = useState(false);
  const [previewOpen,setPreviewOpen] = useState(false);
  const previewTrigger = useRef<HTMLButtonElement>(null);
  const [confirmPublish,setConfirmPublish] = useState(false);
  const { snapshot,refresh } = useApiResource<CourseDetail>(`learning/courses/${id}`);
  const mutation = useApiMutation();
  const enrollment = useApiMutation();
  const [enrollOrigin,setEnrollOrigin] = useState<'hero' | 'outline'>('hero');
  const course = snapshot && 'data' in snapshot ? snapshot.data : undefined;
  const canLearn = Boolean(course?.enrolled && !course.locked);
  const focus = query.get('focus');
  const anchor = focus==='assessment' ? 'course-assessment' : focus==='project' ? 'portfolio-project' : requestedLesson ? 'learning-lesson' : undefined;
  const ready = Boolean(course);
  useEffect(() => {
    if (!ready || !anchor) return;
    document.getElementById(anchor)?.scrollIntoView();
  },[ready,anchor,requestedLesson]);
  useEffect(() => {
    if (!current?.focus || (current.afterEnroll && !canLearn)) return;
    const activeLesson = document.getElementById('learning-lesson');
    activeLesson?.focus({ preventScroll:true });
    activeLesson?.scrollIntoView();
  },[current,canLearn]);
  if (!snapshot) return <p className="muted" role="status">Loading course…</p>;
  if (!course) return <Empty title="Course unavailable">{'error' in snapshot ? snapshot.error : undefined}</Empty>;
  const draft = !course.publishedAt;
  const completion = course.completedLessons ?? [];
  const classroom = canLearn || (course.canManage && !draft);
  const previews = draft ? [] : course.lessons.filter((item) => item.preview);
  const previewVideo = previews.find((item) => item.hasVideo);
  const viewable = classroom || (draft && preview) ? course.lessons : previews;
  const unfinished = course.lessons.filter((item) => !completion.includes(item.number));
  const resume = unfinished.find((item) => item.number===course.resumeLesson) ?? unfinished[0];
  const lesson = viewable.find((item) => item.number===selected) ??
    (classroom ? resume ?? viewable.find((item) => item.number===course.resumeLesson) ?? viewable[0] :
      draft && preview ? viewable[0] : undefined);
  const nextLesson = lesson && (unfinished.find((item) => item.number>lesson.number) ?? unfinished[0]);
  const setSelected = (number:number,focus = true) => setSelection({ number,query:queryKey,focus });
  const assessmentReady = Boolean(course.assessment && canLearn && unfinished.length===0);
  const lockedLessonLabel = course.locked ? 'Premium access required' : 'Enrollment required';
  const enrollBusy = enrollment.busy || Boolean(current?.afterEnroll && !canLearn);

  async function enroll(origin:'hero' | 'outline', firstLesson:number | undefined) {
    setEnrollOrigin(origin);
    if (await enrollment.save(`learning/courses/${id}/enroll`,{})) {
      if (firstLesson) setSelection({ number:firstLesson,query:queryKey,focus:true,afterEnroll:true });
      refresh();
    }
  }

  async function submit(path:string, body:object = {}) {
    const result = await mutation.save(`learning/courses/${id}/`+path,body);
    if (result) refresh();
    return Boolean(result);
  }

  return <div className="learning learning-course-page">
    <Link className="text-link learning-back" href="/learning"><ArrowLeft size={17} /> Back to Learning</Link>
    <header className="learning-course-hero">
      <div className="learning-course-intro">
        <div className="learning-card-heading"><BookOpen size={19} /><span>{course.category} · {course.level} · {course.language}</span>
          {draft && <span className="status">Draft</span>}{course.premiumOnly && <span className="status violet">Premium</span>}</div>
        <h1>{course.title}</h1>{course.moderationHiddenAt && <span className="status">Hidden from catalog</span>}<p className="learning-notes">{course.description}</p>
        <p className="learning-meta">{course.instructor} · {course.lessonCount} lessons · {course.minutes} min</p>
        {course.skills.length>0 && <div className="skill-list">{course.skills.map((skill) => <span key={skill} className="status violet">{skill}</span>)}</div>}
        <div className="learning-actions">
          {draft ? <>
            <button className="button secondary" onClick={() => { setEdit(!edit);setPreview(false); }}>{edit ? 'Close editor' : 'Edit draft'}</button>
            <button className="button secondary" onClick={() => { setPreview(!preview);setEdit(false); }} aria-pressed={preview}>Learner preview</button>
            <button className="button primary" disabled={mutation.busy || edit} onClick={() => setConfirmPublish(true)}>Publish course</button>
          </> : <>
            {course.locked && !course.certificateId && <Link className="button secondary" href={comparePlansHref}>Compare plans</Link>}
            {!course.enrolled && !course.locked && !course.moderationHiddenAt && <button className="button primary" disabled={enrollBusy}
              onClick={() => void enroll('hero',lesson?.number ?? course.lessons[0]?.number)}>{enrollBusy ? 'Enrolling…' : 'Enroll in course'}</button>}
            {canLearn && !course.certificateId && (assessmentReady ?
              <a className="button primary" href="#course-assessment">Go to assessment</a> :
              resume && <button className="button primary" onClick={() => setSelected(resume.number)}>{course.resumeLesson || completion.length ? 'Continue learning' : 'Start learning'}</button>)}
            {!course.moderationHiddenAt && <button className="button secondary" disabled={mutation.busy} aria-pressed={course.saved} onClick={() => void submit('bookmark',{ active:!course.saved })}>
              <Bookmark size={16} /> {course.saved ? 'Saved course' : 'Save course'}</button>}
            {!course.canManage && !course.moderationHiddenAt && <ReportAction label="Report course" path={`reports/course/${id}`} />}
            {course.certificateId && <Link className="button primary" href={certificateHref(course.certificateId)}><Award size={17} /> View certificate</Link>}
            {course.canManage && !course.moderationHiddenAt && !course.newerVersionId && <button className="button secondary" disabled={mutation.busy} onClick={async () => {
              const version = await mutation.save<{ id:number }>(`learning/courses/${id}/versions`,{});
              if (version) router.push(courseHref(version.id));
            }}>Create new version</button>}
            {course.newerVersionId && <Link className="text-link" href={courseHref(course.newerVersionId)}>View newer version</Link>}
          </>}
        </div>
        {enrollOrigin==='hero' && enrollment.error && <p className="form-error" role="alert">{enrollment.error}</p>}
        {!confirmPublish && mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
      </div>
      <CourseArtwork key={course.coverUrl} course={course} trigger={previewTrigger} open={previewVideo ? () => setPreviewOpen(true) : undefined} />
    </header>
    {previewOpen && previewVideo && <Dialog title={previewVideo.title} className="learning-preview-dialog" close={() => {
      setPreviewOpen(false);
      window.requestAnimationFrame(() => previewTrigger.current?.focus({ preventScroll:true }));
    }}>
      {previewVideo.sampleVideo ?
        <SampleLessonVideo asset={previewVideo.sampleVideo} seconds={0} track={false} autoPlay /> :
        <LearningPlayer course={id} lesson={previewVideo.number} title={previewVideo.title} video={previewVideo.video}
          protectedVideo={previewVideo.protectedVideo} seconds={0} track={false} />}
    </Dialog>}
    {draft && confirmPublish && <Dialog title="Publish course" close={() => setConfirmPublish(false)} error={mutation.error}>
      <p>Learners keep this lesson sequence and completion record. Create a new version to make later changes.</p>
      <div className="dialog-footer"><button className="button secondary" onClick={() => setConfirmPublish(false)}>Cancel</button>
        <button className="button primary" disabled={mutation.busy} onClick={async () => {
          if (await submit('publish')) { setConfirmPublish(false);setPreview(false); }
        }}>Confirm publication</button></div>
    </Dialog>}
    <div className="learning-course-layout">
      <div className="learning-course-main">
        {(course.outcomes.length>0 || course.prerequisites) && <section className="card content-card learning-section learning-course-outcomes">
          {course.outcomes.length>0 && <><h2>What you’ll learn</h2><ul>
            {course.outcomes.map((value,index) => <li key={index}><CircleCheck size={17} aria-hidden="true" /> <span>{value}</span></li>)}
          </ul></>}
          {course.prerequisites && <div className="learning-course-prerequisites"><h3>Prerequisites</h3>
            <p className="learning-notes">{course.prerequisites}</p></div>}
        </section>}
        {edit && draft ? <CourseForm draft={course} close={() => setEdit(false)} saved={() => { setEdit(false);refresh(); }} /> : <>
          <section className="card content-card learning-outline learning-anchor" id="course-outline" tabIndex={-1}>
            <h2>Course outline</h2>
            {course.enrolled && <div className="learning-outline-progress"><Progress label="Lesson progress" total={course.lessonCount} completed={completion.length} /></div>}
            {!draft && !classroom && <div className="learning-outline-access">
              <LockKeyhole size={18} aria-hidden="true" />
              <div><strong>{lockedLessonLabel}</strong>
                <p>{course.locked ? (course.enrolled ? 'Renew Premium learning to continue from your saved progress.' : 'This course requires Premium learning. Lessons marked Preview are available now.') :
                  'Enroll to unlock every lesson and start tracking your progress.'}</p>
              </div>
              {course.locked ? <Link className="button secondary compact" href={comparePlansHref}>Compare plans</Link> :
                <button type="button" className="button secondary compact" disabled={enrollBusy}
                  onClick={() => void enroll('outline',lesson?.number ?? course.lessons[0]?.number)}>{enrollBusy ? 'Enrolling…' : 'Enroll in course'}</button>}
              {enrollOrigin==='outline' && enrollment.error && <p className="form-error" role="alert">{enrollment.error}</p>}
            </div>}
            {canLearn && unfinished.length>0 && <p className="learning-meta learning-outline-hint">Open any lesson. Use <strong>Mark complete</strong> or answer its lesson check correctly to record your progress.</p>}
            <ol>{course.lessons.map((item) => {
              const done = completion.includes(item.number);
              const available = viewable.some((candidate) => candidate.number===item.number);
              const Icon = done ? Check : item.hasVideo ? CirclePlay : BookOpen;
              const row = <><Icon size={17} aria-hidden="true" /><span>{item.title}
                {done && <span className="sr-only"> (completed)</span>}
                {!classroom && item.preview && !draft && <small className="learning-preview-label">Preview</small>}</span>
                <span className="learning-outline-meta"><small>{item.minutes} min</small>
                  {!available && !draft && <LockKeyhole size={13} role="img" aria-label={lockedLessonLabel} />}</span></>;
              return <li key={item.number}>{available ?
                <button type="button" aria-current={lesson?.number===item.number ? 'step' : undefined} onClick={() => setSelected(item.number)}>{row}</button> :
                <div>{row}</div>}</li>;
            })}</ol>
          </section>
          {lesson && <LessonView key={`${id}:${lesson.number}:${classroom}:${preview}`} course={id} lesson={lesson} done={completion.includes(lesson.number)}
            preview={!classroom} enrolled={canLearn} canDiscuss={classroom}
            coach={course.coachAvailable} initialTime={course.progress?.find((item) => item.lesson===lesson.number)?.seconds ?? 0}
            refresh={() => { setSelected(lesson.number,false); refresh(); }}
            previewNotice={!draft && !classroom && <p className="learning-meta">{course.locked ? 'Premium learning is required to track your progress.' : 'Enroll to track your progress on this lesson.'}{' '}
              <a className="text-link" href="#course-outline">See course access</a></p>}
            nextStep={course.certificateId ? <Link className="button secondary compact" href={certificateHref(course.certificateId)}>View certificate</Link> :
              assessmentReady ? <a className="button primary compact" href="#course-assessment">Go to assessment <ArrowRight size={16} /></a> :
              nextLesson && <button type="button" className="button secondary compact" onClick={() => setSelected(nextLesson.number)}>Next unfinished lesson <ArrowRight size={16} /></button>} />}
        </>}
        {(classroom || course.canManage) && <ExerciseFiles id={id} edit={draft && course.canManage} />}
      </div>
      <aside className="learning-course-side" aria-label="Course activities and office hours">
        {course.assessment && !draft && <section className="card learning-course-summary learning-course-assessment learning-anchor"
          id={assessmentReady ? undefined : 'course-assessment'}>
          <span className="learning-course-summary-icon"><ClipboardCheck size={24} aria-hidden="true" /></span>
          <div>{assessmentReady ? <strong>Course assessment</strong> : <h2>Course assessment</h2>}
            <p>{course.assessment.questionCount} questions · {course.assessment.passingScore}% to pass</p>
            {course.certificateId ? (assessmentReady ? <a className="text-link" href="#course-assessment">View assessment result</a> :
              <Link className="text-link" href={certificateHref(course.certificateId)}>View certificate</Link>) :
              assessmentReady ? <a className="text-link" href="#course-assessment">Open assessment</a> : <p>
                {course.locked ? 'Premium learning access is required.' :
                  !course.enrolled ? 'Enroll and complete all lessons to unlock the assessment.' :
                  `Complete ${unfinished.length} more ${unfinished.length===1 ? 'lesson' : 'lessons'} to unlock the assessment.`}
              </p>}
          </div>
        </section>}
        {course.project && <div className="card learning-course-summary learning-course-project">
          <span className="learning-course-summary-icon"><FolderOpen size={24} aria-hidden="true" /></span>
          <div><strong>Portfolio project</strong><p>{course.project.title}</p>
            <a className="button secondary compact" href="#portfolio-project">Review project brief <ArrowRight size={15} aria-hidden="true" /></a>
          </div>
        </div>}
        <CourseCommunity course={course} refresh={refresh} />
      </aside>
    </div>
    {assessmentReady && <CourseAssessment course={course} refresh={refresh} />}
    <ProjectWorkspace course={course} />
    {course.canManage && !draft && <InstructorAnalytics course={id} />}
  </div>;
}

function ViewPath({ id }: { id:number }) {
  const { snapshot,refresh } = useApiResource<LearningPath>(`learning/paths/${id}`);
  const mutation = useApiMutation();
  if (!snapshot) return <p className="muted" role="status">Loading path…</p>;
  if ('error' in snapshot) return <Empty title="Learning path unavailable">{snapshot.error}</Empty>;
  const path = snapshot.data;
  const next = path.courses.find((course) => !course.completed);
  return <div className="learning">
    <Link className="text-link learning-back" href="/learning?tab=paths"><ArrowLeft size={17} /> Back to learning paths</Link>
    <header className="card content-card learning-detail">
      <span className="status violet">{path.targetRole || 'Learning path'}</span><h1>{path.title}</h1>
      <p>{path.description}</p>
      {path.prerequisites && <p><strong>Prerequisites</strong> · {path.prerequisites}</p>}
      <Progress total={path.courses.length} completed={path.courses.filter((course) => course.completed).length} label="Path progress" />
      <div className="learning-actions">
        {next && <Link className="button primary" href={courseHref(next.id)}>Open next course <ArrowRight size={17} /></Link>}
        {path.certificateId && <Link className="button primary" href={certificateHref(path.certificateId)}>View path certificate</Link>}
        <button className="button secondary" aria-pressed={path.followed} disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(`learning/paths/${id}/follow`,{ active:!path.followed },'PUT')) refresh();
        }}>{path.followed ? 'Following path' : 'Follow path'}</button>
      </div>
      {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    </header>
    <section className="card content-card learning-section"><h2>Path milestones</h2>
      <ol className="learning-path-milestones">{path.courses.map((course) => <li key={course.id}>
        <Link className="text-link" href={courseHref(course.id)}>{course.title}</Link>
        {course.completed ? <span className="status green">Completed</span> : course.premiumOnly && <span className="status violet">Premium</span>}
      </li>)}</ol>
    </section>
  </div>;
}

function ViewCertificate({ id }: { id:string }) {
  const path = 'learning/certificates/'+id;
  const { snapshot,refresh } = useApiResource<CertificateDetail>(path);
  const mutation = useApiMutation();
  if (!snapshot) return <p className="muted" role="status">Loading certificate…</p>;
  if ('error' in snapshot) return <Empty title="Certificate unavailable">{snapshot.error}</Empty>;
  const certificate = snapshot.data;
  const href = certificate.courseId ? courseHref(certificate.courseId) : certificate.pathId ? pathHref(certificate.pathId) : '/learning';
  return <div className="learning">
    <Link className="text-link learning-back learning-no-print" href={href}><ArrowLeft size={16} /> Back to {certificate.pathId ? 'path' : 'course'}</Link>
    {certificate.moderationHidden && <p className="status">Public verification is paused. Review the decision in Settings.</p>}
    <section className="card learning-certificate">
      <Award size={39} /><p>Linkedup Pro Learning</p><h1>Certificate of Completion</h1>
      <h2>{certificate.recipient}</h2><p>{certificate.title}</p>
      {certificate.assessment && <p className="status green">Assessment passed · {certificate.assessment.score}%</p>}
      <small>Issued {issueDate(certificate.completedAt)} · {certificate.instructor}</small>
      <small>{certificate.id}</small>
    </section>
    <div className="learning-actions learning-no-print">
      {!certificate.moderationHidden && <button className="button secondary" onClick={() => window.print()}>Print or save PDF</button>}
      {!certificate.mine && <ReportAction label="Report certificate" path={`reports/credential/${id}`} />}
      {certificate.mine && !certificate.moderationHidden && <>
        <button className="button primary" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(path,{ active:!certificate.onProfile },'PATCH')) refresh();
        }}>{certificate.onProfile ? 'Remove from profile' : 'Add to profile'}</button>
        <button className="button secondary" disabled={mutation.busy} onClick={async () => {
          if (await mutation.save(path,{ publicShare:!certificate.publicShare },'PATCH')) refresh();
        }}>{certificate.publicShare ? 'Turn off public verification' : 'Enable public verification'}</button>
        {certificate.publicShare && <CopyPublicLink path={verificationHref(id)} />}
      </>}
    </div>
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
  </div>;
}

export function ProfileCertificates({ profileId, close }: { profileId:string;close?:()=>void }) {
  const { snapshot } = useApiResource<Certificate[]>('learning/certificates/profile/'+encodeURIComponent(profileId));
  const items = snapshot && 'data' in snapshot ? snapshot.data : [];
  if (!items.length) return null;
  return <section className={close ? 'member-projects' : 'card content-card learning-profile-certificates'}>
    {close ? <h3>Learning certificates</h3> : <h2>Learning certificates</h2>}
    <ul className="learning-inline-list">{items.map((certificate) => <li key={certificate.id}>
      <Link href={certificateHref(certificate.id)} className="text-link" onClick={close}><Award size={17} /> {certificate.title}</Link>
      <small>{certificate.assessment ? 'Assessment passed · '+certificate.assessment.score+'% · ' : ''}Issued {issueDate(certificate.completedAt)}</small></li>)}</ul>
  </section>;
}

const positive = (value:string | null) => value && /^\d{1,10}$/.test(value) && Number(value)>0 && Number(value)<=2147483647 ? Number(value) : null;
const uuid = (value:string | null) => value && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value) ? value : null;
export function LearningView({ member }: { member:Me }) {
  const [, ,kind, id] = usePathname().split('/');
  const query = useSearchParams();
  const course = positive(kind==='courses' ? id : query.get('course'));
  const path = positive(kind==='paths' ? id : query.get('path'));
  const certificate = uuid(kind==='certificates' ? id : query.get('certificate'));
  if (course) return <ViewCourse key={course} id={course} />;
  if (path) return <ViewPath key={path} id={path} />;
  if (certificate) return <ViewCertificate key={certificate} id={certificate} />;
  return <LearningCatalog member={member} />;
}
