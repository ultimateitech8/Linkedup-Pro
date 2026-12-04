import type { Metadata } from 'next';
import { SuspensionAppeal } from './suspension-appeal';

export const metadata: Metadata = { title:'Account suspension appeal | Linkedup Pro',robots:{ index:false,follow:false } };

export default function SuspensionAppealPage() {
  return <main className="auth-page"><section className="card auth-card">
    <h1>Appeal an account suspension</h1>
    <SuspensionAppeal />
  </section></main>;
}
