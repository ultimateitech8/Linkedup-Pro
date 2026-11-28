import type { Metadata } from 'next';
import { DeleteConfirmation } from './confirmation';

export const metadata: Metadata = { title: 'Confirm account deletion | Linkedup Pro', robots: { index: false, follow: false } };

export default function DeleteAccountPage() {
  return <DeleteConfirmation />;
}
