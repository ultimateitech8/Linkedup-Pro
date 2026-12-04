import type { Metadata } from 'next';
import { BadgeCheck } from 'lucide-react';
import { notFound } from 'next/navigation';
import { issueDate,verificationHref } from '../../../learning-data';
import { loadLearningVerification,publicAccess } from '../../../public-api';
import { PublicEmpty,PublicFrame } from '../../../public-directory';

export const metadata: Metadata = { title:'Verify a learning certificate | Linkedup Pro',robots:{ index:false } };

export default async function CredentialPage({ params }: { params:Promise<{ id:string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) notFound();
  const [certificate,access] = await Promise.all([loadLearningVerification(id).catch(() => undefined),publicAccess()]);
  if (certificate===null) notFound();
  return <PublicFrame access={access} returnTo={verificationHref(id)}>
    <div className="guest-width guest-detail">
      {certificate ? <section className="card learning-certificate">
        <BadgeCheck size={37} /><p>Verified by Linkedup Pro Learning</p><h1>Certificate of Completion</h1>
        <h2>{certificate.recipient}</h2><p>{certificate.title}</p>
        {certificate.assessment && <p className="status green">Assessment passed · {certificate.assessment.score}%</p>}
        <small>Issued {issueDate(certificate.completedAt)} · {certificate.instructor}</small><small>{certificate.id}</small>
      </section> : <PublicEmpty title="Verification temporarily unavailable">Try opening this link again in a moment.</PublicEmpty>}
    </div>
  </PublicFrame>;
}
