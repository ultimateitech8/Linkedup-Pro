import type { CompanyBrand, Job, Person, Post } from './data';

export type CompanyRole = 'none' | 'requested' | 'employee' | 'admin' | 'owner';
export const companySizes = ['1–10','11–50','51–200','201–500','501–1,000','1,001–5,000','5,001+'];
export const companyPermissions = ['content','hiring','analytics'] as const;
export type CompanyPermission = typeof companyPermissions[number];
export type CompanyPage = CompanyBrand & {
  slug: string; tagline: string; description: string; industry: string; size: string; headquarters: string; locations: string[];
  workplace: string; website: string | null; culture: string; ctaLabel: string | null; ctaUrl: string | null;
  logoAlt: string; hasBanner: boolean; bannerAlt: string;
  publiclyListed: boolean; verified: boolean;
  role: CompanyRole; following: boolean; followerCount: number; employeeCount: number;
  openRoles: number; connectionsHere: number; permissions: Record<CompanyPermission, boolean>;
};
export type Showcase = { id: number; kind: 'Product' | 'Showcase'; title: string; description: string; url: string | null };
export type CompanyMember = Pick<Person, 'id' | 'name' | 'image' | 'headline'>;
export type TeamProject = { id:number; title:string; contribution:string; url:string | null; name:string; memberId:string;
  verifier:string; jobId:number | null; jobTitle:string | null; approved?:boolean };
export type CompanyResponse = { responseRate:number; medianHours:number | null; sampleSize:number };
export type CompanyDetail = {
  company: CompanyPage; posts: Post[]; jobs: Job[]; pages: Showcase[];
  team: (CompanyMember & { role: 'employee' | 'admin' | 'owner'; connected:boolean; permissions:CompanyPermission[] })[];
  requests: (CompanyMember & { requestedAt: string })[];
  analytics: { visitorCount: number; followerCount: number; employeeCount: number; openJobs: number; updateCount: number } | null;
  hidden: { id: number; body: string }[];
  interested: boolean; teamProjects: TeamProject[];
  life: { benefits:string; workPolicy:string; hiringProcess:string; employeeStories:string; pinnedPostId:number | null };
  photos: { id:number; alt:string }[];
  response: CompanyResponse | null;
};

export const roleName = { owner: 'Owner', admin: 'Admin', employee: 'Employee' };
export const mayManageCompany = (company: CompanyPage) => company.role === 'owner' || company.role === 'admin';
export const hasCompanyWorkspace = (company: CompanyPage) => mayManageCompany(company) || company.role === 'employee';
export const hasCompanyInbox = (company: CompanyPage) => company.permissions.content || company.permissions.hiring;
