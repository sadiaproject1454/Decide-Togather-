'use client';

import { useActionState, useEffect, useRef } from 'react';
import { acceptWorkspaceInvitationAction } from '@/app/actions/invitations';
import Button from '@/app/components/Button';

interface AcceptInvitationFormProps {
  rawToken: string;
  alreadyMember: boolean;
}

/**
 * Submits invitation acceptance via Server Action while preventing duplicate clicks.
 * Only holds the raw token from the route parameter; never touches token_hash.
 */
export default function AcceptInvitationForm({
  rawToken,
  alreadyMember,
}: AcceptInvitationFormProps) {
  const [state, formAction, pending] = useActionState(
    acceptWorkspaceInvitationAction,
    undefined
  );
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!pending) {
      submittingRef.current = false;
    }
  }, [pending]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (pending || submittingRef.current) {
      e.preventDefault();
      return;
    }
    submittingRef.current = true;
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} className="space-y-4">
      <input type="hidden" name="token" value={rawToken} />

      {state?.error && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm px-3.5 py-2.5 rounded-xl text-left"
        >
          {state.error}
        </div>
      )}

      {alreadyMember && (
        <p className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 px-3.5 py-2.5 rounded-xl text-left leading-relaxed">
          You are already a member of this workspace. Accepting confirms this invitation without
          changing or downgrading your existing role.
        </p>
      )}

      <Button type="submit" fullWidth disabled={pending}>
        {pending
          ? 'Accepting invitation…'
          : alreadyMember
            ? 'Accept & Open Workspace'
            : 'Accept Invitation'}
      </Button>
    </form>
  );
}
