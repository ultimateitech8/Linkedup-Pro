export const serviceCategories = ['Design', 'Development', 'Marketing', 'Writing', 'Business consulting', 'Career coaching', 'Other'] as const;
export const serviceModes = ['Remote', 'On-site', 'Both'] as const;
export const quoteCurrencies = ['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD'] as const;
export type Category = typeof serviceCategories[number];
export type ServiceMode = typeof serviceModes[number];
export type ServiceCurrency = typeof quoteCurrencies[number];
export type Offering = { id: number; title: string; description: string; category: Category; pricingNote: string; active: boolean;
  startingPrice: number | null; priceCurrency: ServiceCurrency | null; deliveryDays: number | null; location: string; saved: boolean };
export type ServiceSearchResult = Pick<Offering, 'id' | 'title' | 'category'> & { providerId: number; name: string };
export type DirectoryOffering = Offering & ServiceSearchResult & {
  memberId: string; image: string | null; headline: string; workMode: ServiceMode; rating: number | null; reviewCount: number; accepting: boolean;
};
export type ServiceDirectory = { offerings: DirectoryOffering[]; next: number | null };
export type ServiceReview = { id: number; name: string; image: string | null; rating: number; body: string; offeringId: number | null; offeringTitle: string | null; createdAt: string };
export type CaseStudy = { id: number; title: string; summary: string; outcome: string; sampleUrl: string | null;
  offeringId: number | null; offeringTitle: string | null; project: { id: number; title: string; url: string | null } | null };
export type Provider = {
  id: number; memberId: string; name: string; image: string | null; headline: string; about: string;
  workMode: ServiceMode; location: string; accepting: boolean; mine: boolean; leads?: number;
  offerings: Offering[]; reviews: ServiceReview[]; rating: number | null; reviewCount: number;
  portfolio: CaseStudy[]; projects?: { id: number; title: string }[];
};
export type ServiceSummary = { id: number; headline: string };
export const requestLabels = {
  requested: 'Requested', quoted: 'Proposal received', accepted: 'Accepted', delivered: 'Delivered',
  completed: 'Completed', declined: 'Declined', cancelled: 'Cancelled', in_progress: 'In progress'
} as const;
export type ServiceProgress = keyof typeof requestLabels;
export type ServiceStatus = Exclude<ServiceProgress, 'in_progress'>;
export type ServiceRequest = {
  id: number; title: string; kind: 'inquiry' | 'proposal'; status: ServiceStatus; offeringTitle: string | null;
  updatedAt: string; role: 'client' | 'provider'; otherName: string; otherImage: string | null; projectBriefId: number | null;
  createdAt: string; startedAt: string | null; threadId: number | null;
  changesRequested: boolean; quoteGroupId: number | null;
};
export type Proposal = { amount: number; currency: ServiceCurrency; scope: string; delivery: string; version: number };
export type QuoteGroup = { id: number; title: string; createdAt: string;
  requests: (ServiceRequest & { quote: Proposal | null; awarded: boolean })[] };
export type RequestBudget = { type: 'quote' } | { type: 'fixed'; currency: ServiceCurrency; amount: number }
  | { type: 'range'; currency: ServiceCurrency; min: number; max: number };
export type RequestDetails = {
  goal: string;
  timeline: { type: 'flexible' } | { type: 'date'; date: string };
  budget: RequestBudget;
  currentSituation?: string;
  references: string[];
  preferences: { language?: string; workMode?: 'Remote' | 'On-site' | 'Either'; categoryPreference?: string; mustHave?: string };
};
export type RequestParties = { serviceName: string; serviceCategory: Category | null; providerName: string; requesterName: string };
export type RequestDetail = ServiceRequest & {
  providerId: number; offeringId: number | null; brief: string; budget: string; quote: Proposal | null; review: { rating: number; body: string } | null;
  details: RequestDetails | null; attachments: { id: number; name: string; size: number }[];
  chatArchived: boolean; chatMuted: boolean;
  proposalChanges: { version: number; body: string; createdAt: string }[];
  projectDeadline: string | null; projectBriefOpen: boolean | null;
  project: { acceptedAt: string; startedAt: string | null; deliveredAt: string | null; completedAt: string | null; cancelledAt: string | null } | null;
  messages: { id: number; body: string; name: string; mine: boolean; createdAt: string; fileName: string | null }[];
} & RequestParties;

export type ServiceProjectCard = { id: number; service: string; title: string; createdAt: string; proposal: boolean };
export type InboxServiceProject = {
  id: number; status: ServiceStatus; startedAt: string | null; role: 'client' | 'provider'; fromBrief: boolean; canAccept: boolean; quote: Proposal | null;
  changesRequested: boolean; quoteGroupId: number | null;
};

export type ProjectBrief = {
  id: number; title: string; description: string; category: Category; budget: number | null; currency: ServiceCurrency | null;
  status: 'open' | 'awarded' | 'closed' | 'expired'; deadline: string; createdAt: string; mine: boolean; clientName: string; clientImage: string | null;
};
export type ProjectBriefDetail = ProjectBrief & {
  eligibleOfferings: Pick<Offering, 'id' | 'title'>[];
  proposals: (Pick<Proposal, 'amount' | 'currency' | 'delivery'> & {
    id: number; name: string; image: string | null; status: ServiceStatus; offeringTitle: string | null;
  })[];
};

export const serviceProviderHref = (providerId: number, offeringId?: number) =>
  `/services?provider=${providerId}${offeringId ? `&listing=${offeringId}` : ''}`;
export const serviceRequestHref = (requestId: number) => '/services?request=' + requestId;
export const quoteGroupHref = (groupId: number) => '/services?quoteGroup=' + groupId;
export const serviceChatHref = (threadId: number) => `/messages?thread=${threadId}`;
export function serviceProgress(request: Pick<ServiceRequest,'status' | 'startedAt'>): ServiceProgress {
  return request.status === 'accepted' && request.startedAt ? 'in_progress' : request.status;
}
export const projectBriefHref = (briefId: number) => '/services?brief=' + briefId;
export const serviceWorkMode = (mode: ServiceMode) => mode === 'Both' ? 'Remote and on-site' : mode;
export const serviceMoney = (amount: number, currency: ServiceCurrency) => new Intl.NumberFormat(undefined, {
  style: 'currency', currency, currencyDisplay: 'code', minimumFractionDigits: amount % 100 === 0 ? 0 : 2
}).format(amount / 100);
export const quoteAmount = (proposal: Proposal) => serviceMoney(proposal.amount, proposal.currency);
export const offeringPrice = (item: Offering) => item.startingPrice !== null && item.priceCurrency
  ? `From ${serviceMoney(item.startingPrice, item.priceCurrency)}` : 'Price on request';
export const offeringDelivery = (days: number | null) => days === null ? 'Delivery by agreement' : `${days} ${days === 1 ? 'day' : 'days'}`;
export const serviceDate = (date: string) => new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', ...(date.length === 10 ? { timeZone: 'UTC' } : {})
}).format(new Date(date));

export function requestBudgetLabel(budget: RequestBudget) {
  if (budget.type === 'quote') return 'Need a quote';
  if (budget.type === 'fixed') return serviceMoney(budget.amount, budget.currency);
  return `${serviceMoney(budget.min, budget.currency)} – ${serviceMoney(budget.max, budget.currency)}`;
}

const categoryPreferenceLabels: Record<Category, string> = {
  Design: 'Design tools or file formats',
  Development: 'Tech stack or platforms',
  Marketing: 'Marketing channels or audience',
  Writing: 'Tone or publication',
  'Business consulting': 'Industry or business context',
  'Career coaching': 'Target role or interview format',
  Other: 'Tools or service preferences'
};

export const requestPreferenceLabel = (category: Category | null) => categoryPreferenceLabels[category ?? 'Other'];
