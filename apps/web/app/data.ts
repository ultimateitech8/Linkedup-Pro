export type OnboardingStatus = 'pending' | 'deferred' | 'complete';
export type ReactionKind = 'like' | 'celebrate' | 'support' | 'love' | 'insightful' | 'funny';

export type Person = {
  id: string; name: string; image: string | null; headline: string;
  location: string; about: string; skills: string[];
  connection: 'connected' | 'sent' | 'received' | 'none';
  following?: boolean;
};
export type Me = Person & { email: string; connections: number; followers: number; followingCount: number; aiAvailable: boolean; isModerator: boolean; isPlatformAdmin: boolean; isPlatformStaff: boolean; isLearningInstructor: boolean;
  twoFactorEnabled: boolean; publicProfile: boolean; publicSections: string[]; publicSlug: string | null; hasBanner: boolean; discoverableForHiring: boolean;
  joinedAt: string; profileUpdatedAt: string; emailVerified: boolean; onboardingStatus?: OnboardingStatus };
export type CompanyBrand = { id: number; name: string; hasLogo: boolean; updatedAt: string };
export type PostCollaborator = {
  id: number; kind: 'person' | 'company'; targetId: string; name: string; headline: string; image: string | null;
  companyId: number | null; hasLogo: boolean; updatedAt: string | null;
};
export type Post = {
  id: number; author: Person; body: string; image?: string; createdAt: string;
  audience?: 'members' | 'connections'; editedAt?: string | null; link?: string | null; video?: string | null; celebration?: string | null;
  attachments?: { id: number; filename: string; mime: string; alt: string }[];
  poll?: { question: string; options: string[]; closesAt: string; choice: number | null; counts: number[] | null; closed: boolean } | null;
  sharedJob?: { id: number; title: string; company: string; closed: boolean } | null;
  mentionedMembers?: { id: string; name: string }[];
  mentionedCompanies?: { id: number; name: string }[];
  collaborators?: PostCollaborator[];
  collaborationInvites?: { id: number; kind: 'person' | 'company'; targetId: string; name: string; status: 'pending' | 'accepted' }[];
  groupId?: number | null; groupName?: string | null; topic?: string | null; canParticipate?: boolean;
  showGroupInFeed?: boolean; prioritizeGroupContent?: boolean;
  commentAudience?: 'members' | 'connections' | 'none'; canComment?: boolean;
  eventId?: number | null; eventTitle?: string | null;
  company?: CompanyBrand | null; followsCompany?: boolean; canManageCompany?: boolean; followingAuthor?: boolean;
  likes: number; liked: boolean; reaction?: ReactionKind | null; reactionCounts?: Partial<Record<ReactionKind, number>>;
  repostCount?: number; reposted?: boolean; canRepost?: boolean; repostedBy?: { id: string; name: string; thoughts?: string } | null;
  saved: boolean; commentCount: number;
  comments: { id: number; name: string; body: string; image: string | null; hasMedia?: boolean; mediaType?: string | null }[];
};
export type JobPublication = { publicationStatus?:'published'|'pending'|'changes_requested'; publicationNote?:string | null };
export type Job = JobPublication & {
  id: number; ownerId: string; title: string; company: string; location: string; workMode: string;
  companyId: number | null; companyVerified?: boolean; canManage: boolean;
  employmentType: string; salary: string; description: string; requiredSkills: string[]; responseDate?: string;
  applicationDeadline?: string | null; interviewStages?: string[]; listingUpdatedAt?: string; deadlinePassed?: boolean;
  color: string; saved: boolean; closed: boolean; createdAt: string; publiclyListed: boolean;
  screeningQuestions: string[]; applyUrl: string | null; experienceLevel: string | null; salaryMin: number | null;
  salaryCurrency: string | null; matchedSkills?: number; hiddenByModeration?: boolean;
};
export type Project = {
  id: number; title: string; contribution: string; url?: string; isPublic: boolean;
  verifiedAt?: string; verifierId?: string; verifier?: string; hasCover?: boolean;
  learningCourseId?: number | null; learningReviewer?: string | null; learningSkills?: string[];
};
export type Resume = { id: number; resumeUrl?: string | null; resumeFileName?: string | null };
export type ScreeningAnswer = { question: string; answer: string };
export type Application = Resume & {
  id: number; jobId: number; title: string; company: string;
  timeline: { status: string; createdAt: string }[];
  screeningAnswers: ScreeningAnswer[];
};
export type Hiring = Resume & { jobId: number; applicantId: string; applicant: string; note: string; status: string; screeningAnswers: ScreeningAnswer[];
  project?: { title: string; contribution: string; url?: string; verified: boolean };
};
export type Notification = { id: number; message: string; category: string; seen: boolean; createdAt: string; articleId?: number | null;
  companyId?: number | null; serviceRequestId?: number | null; postId?: number | null; threadId?: number | null; jobId?: number | null;
  serviceRequestTitle?: string | null;
  collaborationId?: number | null; collaborationStatus?: 'pending' | 'accepted' | 'declined' | null; networkSection?: string | null;
  splitClueMatchId?: number | null; eventId?: number | null };
export type Message = { id: number; sender: string; recipient: string; body: string; createdAt: string };
export type LoginProvider = 'google' | 'apple';
export type AccessOptions = { demoMode: boolean; adminDemoMode?:boolean; emailEnabled: boolean; inviteOnly: boolean; loginProviders?: LoginProvider[] };
export type Dashboard = AccessOptions & {
  me: Me; posts: Post[]; people: Person[]; jobs: Job[]; projects: Project[];
  applications: Application[]; hiring: Hiring[]; notifications: Notification[]; messages: Message[];
  pendingProjects: (Project & { owner: string })[];
};
export type View = 'home' | 'network' | 'jobs' | 'companies' | 'groups' | 'events' | 'publications' | 'learning' | 'services' | 'sales' | 'advertising' | 'analytics' | 'ai' | 'billing' | 'games' | 'messages' | 'saved' | 'profile' | 'member' | 'settings' | 'moderation' | 'admin';
export type Action = (path: string, body?: object, success?: string, method?: string) => Promise<boolean>;

export class RequestError extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}

export async function api<T = { ok: boolean }>(path: string, options?: RequestInit): Promise<T> {
  const headers = new Headers(options?.headers);
  if (typeof options?.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api/${path}`, {
    ...options,
    headers,
    cache: 'no-store'
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(typeof data?.message === 'string' ? data.message : 'The request could not be completed. Try again.',
    typeof data?.code === 'string' ? data.code : undefined);
  return data as T;
}

export const day = (value?: string) => value ? new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', timeZone: value.length === 10 ? 'UTC' : undefined
}).format(new Date(value)) : '';

export const companyImagePath = (brand: CompanyBrand, kind: 'logo' | 'banner') =>
  `/api/companies/${brand.id}/media/${kind}?v=${encodeURIComponent(brand.updatedAt)}`;

export function ago(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}
