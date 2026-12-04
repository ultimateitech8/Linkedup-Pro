export const recordTypes = {
  experience: { heading: 'Experience', title: 'Job title', organization: 'Company', dates: true, current: 'I currently work here' },
  education: { heading: 'Education', title: 'Degree or field of study', organization: 'School', dates: true, current: 'I currently study here' },
  credential: { heading: 'Licenses and certifications', title: 'Credential name', organization: 'Issuing organization', dates: true, current: '' },
  volunteering: { heading: 'Volunteer experience', title: 'Role', organization: 'Organization', dates: true, current: 'I currently volunteer here' },
  award: { heading: 'Honors and awards', title: 'Award name', organization: 'Issuer', dates: false, current: '' },
  language: { heading: 'Languages', title: 'Language', organization: 'Proficiency', dates: false, current: '' },
  'career-break': { heading: 'Career breaks', title: 'Reason or title', organization: '', dates: true, current: 'This career break is ongoing' },
  featured: { heading: 'Featured work', title: 'Title', organization: '', dates: false, current: '' },
  translation: { heading: 'Profile translations', title: 'Language', organization: 'Translated headline', dates: false, current: '' }
} as const;

export type RecordKind = keyof typeof recordTypes;
export type ProfileEntry = {
  id: number; kind: RecordKind; title: string; organization: string; description: string;
  startMonth: string | null; endMonth: string | null; current: boolean; url: string;
};
export type ProfileSkill = { skill: string; count: number; endorsed: boolean };
export type Recommendation = { authorId: string; name: string; body: string; visible: boolean };
export type ProfileArticle = { id: number; title: string; excerpt: string };
export type ProfileDetails = {
  contactEmail: string; website: string; careerStatus: 'open-to-work' | 'hiring' | ''; publicSlug: string | null; hasBanner: boolean;
  publicProfile: boolean; contactVisible: boolean;
  intro: { role: string; position: string; organization: string; companyId: number | null };
  entries: ProfileEntry[]; skills: ProfileSkill[]; recommendations: Recommendation[]; articles: ProfileArticle[];
};
export const profileStatus = { 'open-to-work': 'Open to work', hiring: 'Hiring' } as const;
const month = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
export const entryDate = (value: string) => month.format(new Date(`${value}-01T12:00:00Z`));
export const profilePicture = (id: string, kind: 'photo' | 'banner', publicView = false) =>
  `/api/${publicView ? 'public/' : ''}profiles/${encodeURIComponent(id)}/media/${kind}`;
