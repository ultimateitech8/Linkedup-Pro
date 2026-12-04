export const categories = ['Technical','Business','Soft skills','Certification prep'] as const;
export const levels = ['Beginner','Intermediate','Advanced'] as const;
export const languages = ['English','Hindi','Spanish','French','German','Portuguese','Japanese','Other'] as const;
export const careerRoles = ['Frontend Developer','Product Designer','Data Analyst'] as const;

export type CourseSearchResult = { id:number; title:string; category:typeof categories[number] };
export type Course = CourseSearchResult & {
  description:string; level:typeof levels[number]; skills:string[]; instructor:string; language:string; coverUrl:string;
  publishedAt:string | null; premiumOnly:boolean; lessonCount:number; minutes:number; saved:boolean; enrolled:boolean;
  completedLessons:number[] | null; completedAt:string | null; resumeLesson:number | null; certificateId:string | null;
  outcomes:string[]; prerequisites:string; recommendation?:string | null;
  hasAssessment:boolean;
};
export type LessonQuiz = { prompt:string; choices:string[] };
export type LessonResource = { title:string; url:string };
export type LessonInput = {
  title:string; minutes:number; notes:string; video:string; exercise:string; streamId?:string; sampleVideo?:string; transcript?:string;
  preview?:boolean; resources?:LessonResource[]; quiz:(LessonQuiz & { answer:number; explanation?:string }) | null;
};
export type CourseLesson = {
  number:number; title:string; minutes:number; preview:boolean; hasVideo:boolean; notes?:string; video?:string;
  exercise?:string; transcript?:string; protectedVideo?:boolean; sampleVideo?:string; resources?:LessonResource[]; quiz?:LessonQuiz | null;
};
export type ProjectBrief = { title:string; brief:string; criteria:string[]; criterionSkills?:string[];
  starter?:LessonResource; example?:string; exampleUrl?:string; samplePack?:string };
export type AssessmentInput = { passingScore:number; questionCount:number;
  questions:(LessonQuiz & { answer:number; skill:string; lesson:number; explanation?:string })[] };
export type CourseDetail = Course & {
  locked:boolean; canManage:boolean; moderationHiddenAt?:string|null; lessons:CourseLesson[]; draftLessons?:LessonInput[];
  assessment:Pick<AssessmentInput,'questionCount'|'passingScore'> | null; draftAssessment?:AssessmentInput | null;
  progress:{ lesson:number; seconds:number }[] | null; project:ProjectBrief | null;
  rating:{ average:number | null; count:number; mine:number | null };
  newerVersionId:number | null; hostedVideoAvailable:boolean; coachAvailable:boolean;
};
export type LearningPath = { id:number; title:string; description:string; targetRole:string; prerequisites:string;
  followed:boolean; certificateId:string | null; courses:{ id:number; title:string; completed:boolean; premiumOnly:boolean }[] };
export type Catalog = { courses:Course[]; next:number | null };
export type LearningHome = { careerGoal:string; weeklyMinutes:number; minutesThisWeek:number; remind:boolean; continueCourse:number | null;
  resume:{ courseId:number; title:string; lesson:number | null; lessonTitle:string | null; assessment:boolean; completed:number; total:number } | null;
  pathMilestone:{ id:number; title:string; courseId:number; courseTitle:string; completed:number; total:number; followed:boolean } | null;
  hostedVideoAvailable:boolean; coachAvailable:boolean };
export type Certificate = { id:string; courseId:number | null; pathId:number | null; title:string; recipient:string; instructor:string; completedAt:string;
  assessment?:{ score:number; passingScore:number } | null };
export type CertificateDetail = Certificate & { mine:boolean; moderationHidden?:boolean; onProfile:boolean | null; publicShare:boolean | null };
export type CaseStudy = { challenge:string; approach:string; outcome:string };
export type CaseStudyDetail = { id:number; title:string; contribution:string; url:string; caseStudy:CaseStudy | null;
  learner:string; learnerId:string; courseId:number; courseTitle:string; reviewer:string | null; approvedAt:string; skills:string[]; criteria:string[] };
type ProjectReview = { criteria:boolean[]; feedback:string; criterionFeedback?:string[] };
export type ProjectRevision = { revision:number; url:string; contribution:string; caseStudy:CaseStudy | null; submittedAt:string;
  review:ProjectReview | null; decision:'changes' | 'approved' | null; reviewedAt?:string | null };
export type Submission = {
  id:number; url:string; contribution:string; status:'submitted' | 'changes' | 'resubmitted' | 'approved'; revision:number;
  review:ProjectReview | null; reviewerName:string | null; projectId:number | null; onProfile:boolean | null;
  caseStudy:CaseStudy | null; publicShare:boolean; history:ProjectRevision[] | null;
  learner?:string;
};
export type TrainingAssignment = {
  id:number; companyId:number; company:string; pathId:number; path:string; dueOn:string;
  name:string; employeeId:string; total:number; completed:number; enrolled:number; status:'Assigned' | 'In progress' | 'Completed' | 'Overdue';
};

export const courseHref = (id:number) => '/learning/courses/' + id;
export const pathHref = (id:number) => '/learning/paths/' + id;
export const certificateHref = (id:string) => '/learning/certificates/' + id;
export const verificationHref = (id:string) => '/credentials/' + id;
export const caseStudyHref = (id:number) => '/work/' + id;
export const lessonHref = (course:number,lesson:number) => courseHref(course)+'?lesson='+lesson+'#learning-lesson';
export const projectHref = (course:number) => courseHref(course)+'?focus=project#portfolio-project';
export const issueDate = (value:string) => new Intl.DateTimeFormat('en',{ dateStyle:'long',timeZone:'UTC' }).format(new Date(value));
export const timestamp = (seconds:number) => Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
