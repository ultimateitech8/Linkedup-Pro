'use client';

import { useApiMutation } from '../../../api-resource';

export function AcceptInvitation({ token }: { token:string }) {
  const mutation = useApiMutation();
  return <>
    {mutation.error && <p className="form-error" role="alert">{mutation.error}</p>}
    <button type="button" className="button primary full" disabled={mutation.busy} onClick={async () => {
      if (await mutation.save('admin/staff-invitations/accept',{ token })) window.location.replace('/admin');
    }}>Accept staff invitation</button>
  </>;
}
