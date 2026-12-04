import { Paperclip } from 'lucide-react';
import { requestBudgetLabel, requestPreferenceLabel, serviceDate, type RequestDetails, type RequestParties } from './service-data';

export function ServiceRequestContext({ serviceName, serviceCategory, providerName, requesterName, receipt }: RequestParties & {
  receipt?: { id: number; createdAt: string };
}) {
  return <dl className="service-request-context">
    <div><dt>Service</dt><dd>{serviceName}</dd></div>
    {serviceCategory && <div><dt>Category</dt><dd>{serviceCategory}</dd></div>}
    <div><dt>Provider</dt><dd>{providerName}</dd></div>
    <div><dt>Requested by</dt><dd>{requesterName}</dd></div>
    {receipt && <>
      <div><dt>Request ID</dt><dd>#{receipt.id}</dd></div>
      <div><dt>Submitted</dt><dd><time dateTime={receipt.createdAt}>{new Date(receipt.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time></dd></div>
    </>}
  </dl>;
}

export function ServiceBriefSummary({ details, brief, category, attachments, message }: {
  details: RequestDetails; brief: string; category: RequestParties['serviceCategory']; message?: string;
  attachments: { name: string; href?: string }[];
}) {
  const { goal, timeline, budget, currentSituation, preferences, references } = details;
  const preferenceItems = [
    ['Language', preferences.language], ['Work mode', preferences.workMode],
    [requestPreferenceLabel(category), preferences.categoryPreference], ['Must-have requirements', preferences.mustHave]
  ];
  return <dl className="service-request-summary">
    <div><dt>Project goal</dt><dd>{goal}</dd></div>
    <div><dt>Requirements &amp; deliverables</dt><dd>{brief}</dd></div>
    <div><dt>Timeline</dt><dd>{timeline.type === 'date' ? serviceDate(timeline.date) : 'Flexible'}</dd></div>
    <div><dt>Budget</dt><dd>{requestBudgetLabel(budget)}</dd></div>
    {currentSituation && <div><dt>Current situation</dt><dd>{currentSituation}</dd></div>}
    {preferenceItems.some(([, value]) => value) && <div><dt>Service preferences</dt><dd>
      <ul>{preferenceItems.map(([label, value]) => value && <li key={label}><strong>{label}</strong> {value}</li>)}</ul>
    </dd></div>}
    {references.length > 0 && <div><dt>Reference links</dt><dd><ul>{references.map((url) => <li key={url}>
      <a className="text-link" href={url} target="_blank" rel="noopener noreferrer">{url}</a>
    </li>)}</ul></dd></div>}
    {attachments.length > 0 && <div><dt>Attachments</dt><dd><ul>{attachments.map((file, index) => <li key={file.href ?? `${file.name}-${index}`}>
      {file.href ? <a className="text-link service-request-file" href={file.href} download><Paperclip size={15} /> {file.name}</a> : file.name}
    </li>)}</ul></dd></div>}
    {message && <div><dt>Message to provider</dt><dd>{message}</dd></div>}
  </dl>;
}
