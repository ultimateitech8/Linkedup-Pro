import type { PoolClient } from 'pg';
import { db,demoMode,isLearningInstructor,type LearningInstructorAccount } from './database.js';
import { launchTracks } from './learning-launch-content.js';

export async function seedLearning(client: PoolClient, instructorId: string) {
  const samples = [
    {
      title: 'Write a case study that shows your thinking', category: 'Business', level: 'Beginner', skills: ['Product design', 'Communication'],
      description: 'Build a portfolio story around a decision, the evidence behind it, and what changed after you shipped.',
      lessons: [
        { title: 'Choose the decision to explain', minutes: 7, video: '',
          notes: 'Start with one product decision you can explain clearly. Write down the options you had, the trade-off you faced, and the evidence you used to choose. Lead the story with what was at stake for the people using the product.',
          exercise: 'Pick one project and write three sentences: the situation, the decision, and the evidence.',
          quiz: { prompt: 'Which opening gives the reader an outcome and a decision to follow?',
            choices: ['I used four design tools.', 'We shortened onboarding after usability sessions exposed an unclear first step.', 'Our team delivered several screens.'],
            answer: 1 } },
        { title: 'Show what changed', minutes: 8, video: '', quiz: null,
          notes: 'Compare the state before the change with the state after it. Use a measurement if you have one. Observed behaviors or feedback can also provide evidence. State what you would measure next.',
          exercise: 'Add a before-and-after observation to your story, then have a colleague read it without extra context.' }
      ]
    },
    {
      title: 'Give design feedback people can use', category: 'Soft skills', level: 'Beginner', skills: ['Communication', 'Team leadership'],
      description: 'Run a focused critique and leave the team with an actionable next step.',
      lessons: [
        { title: 'Agree on the question', minutes: 6, video: '', quiz: null,
          notes: 'Ask the presenter which decision is still open and which constraints the team is working within. Invite participants to give feedback on that specific decision.',
          exercise: 'Rewrite a vague request for feedback as a question about a specific decision.' },
        { title: 'Turn observations into suggestions', minutes: 9, video: '',
          notes: 'Describe what you noticed and how it changes the experience. Offer one testable suggestion and give the presenter time to respond.',
          exercise: 'Turn “this screen is confusing” into an observation with a suggested next step.',
          quiz: { prompt: 'Which feedback gives the presenter a specific action to try?',
            choices: ['Test moving the due date next to the task title and see if people notice it sooner.', 'It doesn’t feel right.', 'Make it cleaner.'], answer: 0 } }
      ]
    },
    {
      title: 'Get started with Git', category: 'Technical', level: 'Beginner', skills: ['Git', 'Version control'],
      description: 'Learn how a local repository records changes and practice making your first commit.',
      lessons: [
        { title: 'Understand version control', minutes: 10, video: 'https://www.youtube.com/watch?v=r8jQ9hVA2qs', quiz: null,
          notes: 'Featured video by GitHub. A repository records project changes over time. Each commit captures a set of changes and an explanation you can use to understand the project later.',
          exercise: 'Choose a small directory of practice files and list three changes you would record in separate commits.' },
        { title: 'Record a change', minutes: 10, video: '',
          notes: 'Run git status to see your changes. Use git add to stage the file you want to include, then git commit to record the staged changes with a message that explains what you changed.',
          exercise: 'In a practice repository, add a README and make a commit with a message that describes the change.',
          quiz: { prompt: 'Which command records the changes you staged in the repository?',
            choices: ['git status', 'git log', 'git commit'], answer: 2 } }
      ]
    }
  ];
  const courseIds: number[] = [];
  for (const course of samples) {
    const { rows: [saved] } = await client.query<{ id: number }>(`INSERT INTO learning_courses
      (instructor_id,title,description,category,level,skills,lessons,published_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,now()) RETURNING id`,
    [instructorId, course.title, course.description, course.category, course.level, course.skills, JSON.stringify(course.lessons)]);
    courseIds.push(saved.id);
  }
  const { rows: [path] } = await client.query<{ id: number }>(`INSERT INTO learning_paths(title,description)
    VALUES('Communicate your design decisions','Develop a clear case study, then practice giving feedback in a design review.') RETURNING id`);
  await client.query('INSERT INTO learning_path_courses(path_id,position,course_id) VALUES($1,1,$2),($1,2,$3)',
    [path.id, courseIds[0], courseIds[1]]);
}

const careerTracks = [
  { role:'Frontend Developer', description:'Build an accessible interface, then connect it to real product data.',
    skills:['React','TypeScript','Accessibility'], courses:[
      { title:'Build an accessible React interface', focus:'keyboard navigation and focus order',
        lesson:'Try the same task with Tab, Shift+Tab, Enter, and Escape. Record where focus stops and where it should return after a dialog closes.',
        exercise:'Build one accessible dialog and record three keyboard checks.' },
      { title:'Work with API data in React', focus:'loading, error and empty states',
        lesson:'Model loading, empty, error, and success explicitly. Keep the retry action close to the error and preserve the user’s input across requests.',
        exercise:'Implement a results list with all four states and a retry button.' }
    ] },
  { role:'Product Designer', description:'Turn interview evidence into a prototype and explain the decisions you made.',
    skills:['Product design','User research','Figma'], courses:[
      { title:'Plan a focused usability study', focus:'unbiased tasks and evidence',
        lesson:'Choose a realistic task and let participants use their own words. Ask what they expected before explaining the interface.',
        exercise:'Write one neutral task prompt and a short guide for capturing observations.' },
      { title:'Build and test a product prototype', focus:'prototyping a decision',
        lesson:'Choose the riskiest interaction and build only enough of it to test that decision. Capture the result and identify what still needs evidence.',
        exercise:'Share an annotated prototype and explain which part of the result changed your next iteration.' }
    ] },
  { role:'Data Analyst', description:'Use SQL and visual explanations to turn a question into a decision.',
    skills:['SQL','Data visualization','Analytics'], courses:[
      { title:'Answer product questions with SQL', focus:'data grain and aggregation',
        lesson:'Check the grain of each input before joining. Compare row counts and unique keys before and after the join to catch double-counting.',
        exercise:'Write a query for weekly activation and state what each output row represents.' },
      { title:'Design a decision-ready dashboard', focus:'clear metrics and useful charts',
        lesson:'Start with who reads the chart and what they can change. Label the denominator and time window so the audience can interpret movement.',
        exercise:'Build a one-page dashboard with a metric definition, a chart, and a recommended next step.' }
    ] }
] as const;

export async function seedCareerLearning(client: PoolClient, instructor: string) {
  for (const track of careerTracks) {
    const { rows:[path] } = await client.query<{ id:number }>(`INSERT INTO learning_paths(instructor_id,title,target_role,description,prerequisites)
      SELECT $1,$2,$2,$3,'Start with an interest in the role. The first course introduces the core concepts.'
      WHERE NOT EXISTS (SELECT 1 FROM learning_paths WHERE instructor_id=$1 AND target_role=$2 AND launch_track IS NULL
        AND (title=$2 OR description=$3)) RETURNING id`,
    [instructor,track.role,track.description]);
    if (!path) continue;
    for (const [index,course] of track.courses.entries()) {
      const brief = index===1 ? {
        title:track.role+' portfolio project',brief:course.exercise,
        criteria:['State the problem and the decision your project supports.','Show the work and explain one important trade-off.',
          'Describe what you would validate or improve next.']
      } : null;
      const lessons = [
        { title:'Start with '+course.focus,minutes:10,notes:course.lesson,video:'',preview:true,exercise:'Write down one concrete example from a project you know.',quiz:null },
        { title:'Apply it to a small project',minutes:18,notes:'Make a small example you can review in one sitting. Explain who it is for and what you expect them to do next.',
          exercise:course.exercise,video:'',quiz:{
            prompt:'What should you include when sharing the result with your reviewer?',
            choices:['Only the final artifact','The work, the decision, and the evidence you used','Every tool you considered'],answer:1,
            explanation:'The decision and evidence let a reviewer understand why the result fits the original task.'
          } }
      ];
      const { rows:[saved] } = await client.query<{ id:number }>(`INSERT INTO learning_courses(
        instructor_id,title,description,category,level,skills,lessons,published_at,outcomes,project_brief)
        VALUES($1,$2,$3,$4,$5,$6,$7,now(),$8,$9) RETURNING id`,
      [instructor,course.title,course.exercise,track.role==='Product Designer' ? 'Business' : 'Technical',index ? 'Intermediate' : 'Beginner',
        track.skills,JSON.stringify(lessons),[course.exercise],brief && JSON.stringify(brief)]);
      await client.query('INSERT INTO learning_path_courses(path_id,position,course_id) VALUES($1,$2,$3)',[path.id,index+1,saved.id]);
    }
  }
}

export async function installLaunchTracks(client:PoolClient,instructor:string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('linkedup-learning-launch-tracks'))");
  for (const track of launchTracks) {
    const { rows:[path] } = await client.query<{ id:number }>(`INSERT INTO learning_paths
      (instructor_id,title,target_role,description,prerequisites,launch_track)
      VALUES($1,$2,$3,$4,'Begin with the first course. Use a small practice example you can share.',$3)
      ON CONFLICT(launch_track) DO NOTHING RETURNING id`,
    [instructor,track.role+' Foundations',track.role,track.description]);
    if (!path) continue;
    for (const [index,course] of track.courses.entries()) {
      const [badQuestion] = course.bank;
      const lessons = [
        { title:course.slides[0][0],minutes:6,preview:true,sampleVideo:course.id,
          transcript:course.slides.map((slide) => slide[2]).join('\n\n'),
          notes:course.slides.map(([title,takeaway]) => title+'\n'+takeaway).join('\n\n'),video:'' },
        { title:course.second,minutes:15,notes:course.exercise,exercise:course.exercise,video:'',
          quiz:{ prompt:badQuestion[0],choices:badQuestion[1],answer:badQuestion[2],explanation:course.slides[0][2] } }
      ];
      const assessment = { passingScore:66,questionCount:3,questions:course.bank.map(([prompt,choices,answer],position) =>
        ({ prompt,choices,answer,skill:course.skill,lesson:position===0 ? 1 : 2,explanation:'' })) };
      const project = 'project' in course ? {
        title:course.project.title,brief:course.exercise,criteria:course.project.criteria,criterionSkills:course.project.tags,
        example:course.project.example,samplePack:course.id
      } : null;
      const { rows:[saved] } = await client.query<{ id:number }>(`INSERT INTO learning_courses
        (instructor_id,title,description,category,level,skills,lessons,published_at,outcomes,project_brief,assessment)
        VALUES($1,$2,$3,$4,$5,$6,$7,now(),$8,$9,$10) RETURNING id`,
      [instructor,course.title,course.exercise,track.role==='Product Designer' ? 'Business' : 'Technical',
        index ? 'Intermediate' : 'Beginner',course.skills,JSON.stringify(lessons),[course.exercise],
        project ? JSON.stringify(project) : null,JSON.stringify(assessment)]);
      await client.query('INSERT INTO learning_path_courses(path_id,position,course_id) VALUES($1,$2,$3)',[path.id,index+1,saved.id]);
    }
  }
}

export async function installConfiguredLaunchTracks() {
  const email = process.env.LEARNING_LAUNCH_INSTRUCTOR_EMAIL?.trim().toLowerCase();
  if (!email || demoMode) return;
  const { rows:[instructor] } = await db.query<LearningInstructorAccount & { id:string }>(
    'SELECT id,email,"emailVerified","learningInstructorAccess" FROM "user" WHERE lower(email)=$1 AND "emailVerified"',[email]);
  if (!instructor || !isLearningInstructor(instructor)) {
    console.warn('Learning launch courses were not installed. Use a verified learning instructor account.');
    return;
  }
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await installLaunchTracks(client,instructor.id);
    await client.query('COMMIT');
  } catch (failure) {
    await client.query('ROLLBACK');
    throw failure;
  } finally { client.release(); }
}
