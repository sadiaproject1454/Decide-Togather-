'use client';

import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import {
  createWorkspaceInvitationAction,
  revokeWorkspaceInvitationAction,
} from '@/app/actions/invitations';
import { Badge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import type { WorkspaceInvitationItem, WorkspaceInvitationStatus } from '@/app/lib/types';

interface WorkspaceInvitationsPanelProps {
  workspaceId: number;
  workspaceName: string;
  invitations: WorkspaceInvitationItem[];
  loadError: string | null;
}

const STATUS_BADGE_MAP: Record<
  WorkspaceInvitationStatus,
  { label: string; color: 'yellow' | 'green' | 'red' | 'gray' }
> = {
  pending: { label: 'Pending', color: 'yellow' },
  accepted: { label: 'Accepted', color: 'green' },
  revoked: { label: 'Revoked', color: 'red' },
  expired: { label: 'Expired', color: 'gray' },
};

function validateEmailClient(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Please enter a valid email address.';
  }
  if (trimmed.length > 254) {
    return 'Email address must be 254 characters or fewer.';
  }
  return null;
}

function formatShortDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '—';
  }
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function WorkspaceInvitationsSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading invitations"
      className="pt-6 border-t border-gray-200 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="h-5 w-32 bg-gray-200 rounded animate-pulse" />
        <div className="h-4 w-16 bg-gray-100 rounded animate-pulse" />
      </div>
      <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
        <div className="h-3.5 w-2/3 bg-gray-100 rounded animate-pulse" />
        <div className="h-9 w-full bg-gray-100 rounded-lg animate-pulse" />
        <div className="h-9 w-full bg-gray-100 rounded-lg animate-pulse" />
        <div className="h-8 w-full bg-gray-100 rounded-lg animate-pulse" />
      </div>
      <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-2.5">
        <div className="h-4 w-3/4 bg-gray-100 rounded animate-pulse" />
        <div className="h-3 w-1/2 bg-gray-100 rounded animate-pulse" />
      </div>
    </div>
  );
}

export default function WorkspaceInvitationsPanel({
  workspaceId,
  workspaceName,
  invitations,
  loadError,
}: WorkspaceInvitationsPanelProps) {
  const [clientError, setClientError] = useState('');
  const [createState, createFormAction, createPending] = useActionState(
    createWorkspaceInvitationAction,
    undefined
  );
  const [dismissedActionId, setDismissedActionId] = useState<number | null>(null);
  const [copiedActionId, setCopiedActionId] = useState<number | null>(null);
  const [clipboardError, setClipboardError] = useState('');

  const [revokeFeedback, setRevokeFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<WorkspaceInvitationItem | null>(null);
  const [revokeDialogError, setRevokeDialogError] = useState('');
  const [revokePending, startRevokeTransition] = useTransition();

  const createFormRef = useRef<HTMLFormElement>(null);
  const lastResetActionId = useRef<number | undefined>(undefined);
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (
      createState?.success &&
      createState.actionId &&
      createState.actionId !== lastResetActionId.current
    ) {
      lastResetActionId.current = createState.actionId;
      createFormRef.current?.reset();
    }
  }, [createState]);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!revokeTarget) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !revokePending) {
        setRevokeTarget(null);
        setRevokeDialogError('');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [revokeTarget, revokePending]);

  function handleCreateSubmit(e: React.FormEvent<HTMLFormElement>) {
    setRevokeFeedback(null);
    setClipboardError('');

    const formData = new FormData(e.currentTarget);
    const emailErr = validateEmailClient(String(formData.get('email') ?? ''));
    if (emailErr) {
      e.preventDefault();
      setClientError(emailErr);
      return;
    }

    const roleValue = String(formData.get('role') ?? '').trim();
    if (roleValue !== 'member' && roleValue !== 'admin') {
      e.preventDefault();
      setClientError('Role must be either admin or member.');
      return;
    }

    setClientError('');
  }

  const createdInviteIsNoLongerPending = Boolean(
    createState?.actionId &&
      invitations.some((inv) => inv.id === createState.actionId && inv.status !== 'pending')
  );

  const activeCreatedInvite =
    createState?.invitationUrl &&
    createState.actionId &&
    createState.actionId !== dismissedActionId &&
    !createdInviteIsNoLongerPending
      ? {
          actionId: createState.actionId,
          url: createState.invitationUrl,
          invitedEmail: createState.invitation?.invited_email ?? '',
          role: createState.invitation?.role ?? 'member',
        }
      : null;

  async function handleCopyInvitationUrl(actionId: number, url: string) {
    setClipboardError('');
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setClipboardError('Clipboard is unavailable in this browser. Copy the link manually.');
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      setCopiedActionId(actionId);
      if (copyResetTimerRef.current) {
        clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = setTimeout(() => {
        setCopiedActionId((prev) => (prev === actionId ? null : prev));
      }, 2500);
    } catch {
      setClipboardError('Could not access clipboard. Select and copy the invitation link manually.');
    }
  }

  function handleConfirmRevoke(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!revokeTarget || revokePending) return;

    setRevokeDialogError('');
    setRevokeFeedback(null);

    const formData = new FormData(e.currentTarget);
    startRevokeTransition(async () => {
      const res = await revokeWorkspaceInvitationAction(undefined, formData);
      if (res?.error) {
        setRevokeDialogError(res.error);
        return;
      }
      const revokedEmail = revokeTarget.invited_email;
      setRevokeTarget(null);
      setRevokeFeedback({
        type: 'success',
        text: res?.success ?? `Revoked invitation for ${revokedEmail}.`,
      });
    });
  }

  const createErrorMessage = clientError || createState?.error;
  const pendingCount = invitations.filter((inv) => inv.status === 'pending').length;

  return (
    <section aria-labelledby="workspace-invitations-heading" className="pt-6 border-t border-gray-200 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 id="workspace-invitations-heading" className="font-semibold text-gray-900">
          Invitations ({pendingCount} pending)
        </h3>
      </div>

      {/* Create Invitation Form */}
      <form
        ref={createFormRef}
        action={createFormAction}
        onSubmit={handleCreateSubmit}
        noValidate
        className="bg-white border border-gray-200 rounded-xl p-4 space-y-3"
      >
        <input type="hidden" name="workspaceId" value={workspaceId} />

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-700">
            Invite by Link
          </h4>
          <p className="text-[11px] text-gray-500 mt-1 leading-relaxed">
            Generate a single-use invitation link locked to the recipient&apos;s verified email.
          </p>
        </div>

        {createErrorMessage && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg"
          >
            {createErrorMessage}
          </div>
        )}

        {createState?.success && !clientError && !revokeFeedback && (
          <div
            role="status"
            className="bg-green-50 border border-green-200 text-green-700 text-xs px-3 py-2 rounded-lg"
          >
            ✅ {createState.success}
          </div>
        )}

        <div>
          <label htmlFor="invite-member-email" className="block text-xs font-medium text-gray-700 mb-1">
            Recipient email <span className="text-red-500">*</span>
          </label>
          <input
            id="invite-member-email"
            name="email"
            type="email"
            required
            aria-required="true"
            maxLength={254}
            disabled={createPending}
            onChange={() => {
              if (clientError) setClientError('');
            }}
            placeholder="teammate@example.com"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-gray-50"
          />
        </div>

        <div>
          <label htmlFor="invite-member-role" className="block text-xs font-medium text-gray-700 mb-1">
            Role
          </label>
          <select
            id="invite-member-role"
            name="role"
            defaultValue="member"
            disabled={createPending}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-gray-50"
          >
            <option value="member">Member (collaborate on decisions)</option>
            <option value="admin">Admin (manage workspace &amp; members)</option>
          </select>
        </div>

        <Button type="submit" size="sm" fullWidth disabled={createPending}>
          {createPending ? 'Generating link…' : 'Create Invitation Link'}
        </Button>
      </form>

      {/* One-time Invitation URL Display (never persisted to storage or reloaded) */}
      {activeCreatedInvite && (
        <div
          role="region"
          aria-label="Generated invitation link"
          className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-indigo-900">
                One-time invitation link ready
              </p>
              <p className="text-[11px] text-indigo-700 mt-0.5 leading-relaxed">
                Share this link with{' '}
                <strong className="break-all">{activeCreatedInvite.invitedEmail}</strong>. For
                security, it cannot be viewed again after you dismiss this box or leave the page.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDismissedActionId(activeCreatedInvite.actionId);
                setCopiedActionId(null);
                setClipboardError('');
              }}
              className="text-[11px] font-medium text-indigo-700 hover:text-indigo-900 shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-2">
            <input
              type="text"
              readOnly
              value={activeCreatedInvite.url}
              aria-label="Generated invitation URL"
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-indigo-200 rounded-lg text-xs font-mono text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                handleCopyInvitationUrl(activeCreatedInvite.actionId, activeCreatedInvite.url)
              }
              className="shrink-0"
            >
              {copiedActionId === activeCreatedInvite.actionId ? 'Copied!' : 'Copy Link'}
            </Button>
          </div>

          {clipboardError && (
            <p role="alert" className="text-[11px] text-red-700">
              {clipboardError}
            </p>
          )}
        </div>
      )}

      {/* Revoke Action Feedback */}
      {revokeFeedback && (
        <div
          role={revokeFeedback.type === 'error' ? 'alert' : 'status'}
          className={`text-xs px-3 py-2.5 rounded-lg border ${
            revokeFeedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-green-50 border-green-200 text-green-700'
          }`}
        >
          {revokeFeedback.type === 'success' ? `✅ ${revokeFeedback.text}` : revokeFeedback.text}
        </div>
      )}

      {/* Invitations List */}
      {loadError ? (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-700 text-xs px-3.5 py-3 rounded-xl"
        >
          {loadError}
        </div>
      ) : invitations.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-200 rounded-xl p-6 text-center text-xs text-gray-400">
          No invitations sent for this workspace yet.
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
          {invitations.map((invitation) => {
            const statusMeta = STATUS_BADGE_MAP[invitation.status];
            const isPending = invitation.status === 'pending';

            return (
              <div key={invitation.id} className="p-4 space-y-2.5">
                <div className="space-y-1.5">
                  <p className="text-sm font-medium text-gray-900 break-all">
                    {invitation.invited_email}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      label={invitation.role === 'admin' ? 'Admin' : 'Member'}
                      color={invitation.role === 'admin' ? 'indigo' : 'gray'}
                    />
                    <Badge label={statusMeta.label} color={statusMeta.color} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-gray-500">
                  <span>Sent {formatShortDate(invitation.created_at)}</span>
                  {invitation.status === 'accepted' && invitation.accepted_at ? (
                    <span>Accepted {formatShortDate(invitation.accepted_at)}</span>
                  ) : invitation.status === 'revoked' && invitation.revoked_at ? (
                    <span>Revoked {formatShortDate(invitation.revoked_at)}</span>
                  ) : (
                    <span>
                      {invitation.status === 'expired' ? 'Expired' : 'Expires'}{' '}
                      {formatShortDate(invitation.expires_at)}
                    </span>
                  )}
                </div>

                {isPending && (
                  <div className="flex justify-end pt-0.5">
                    <button
                      type="button"
                      disabled={revokePending}
                      onClick={() => {
                        setRevokeDialogError('');
                        setRevokeTarget(invitation);
                      }}
                      className="text-[11px] font-medium text-red-600 hover:text-red-700 px-2.5 py-1 rounded-lg border border-red-200 bg-white hover:bg-red-50 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      Revoke
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Dialog for Revoking Pending Invitation */}
      {revokeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="revoke-invitation-dialog-title"
        >
          <form
            onSubmit={handleConfirmRevoke}
            className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <input type="hidden" name="invitationId" value={revokeTarget.id} />

            <div>
              <h3 id="revoke-invitation-dialog-title" className="text-base font-bold text-gray-900">
                Revoke Invitation?
              </h3>
              <p className="text-sm text-gray-600 mt-1.5 leading-relaxed">
                Revoke the pending{' '}
                <strong className="text-gray-900">
                  {revokeTarget.role === 'admin' ? 'Admin' : 'Member'}
                </strong>{' '}
                invitation for{' '}
                <strong className="text-gray-900 break-all">{revokeTarget.invited_email}</strong> in{' '}
                <strong className="text-gray-900">{workspaceName}</strong>? This invitation link
                will immediately stop working.
              </p>
            </div>

            {revokeDialogError && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg"
              >
                {revokeDialogError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={revokePending}
                onClick={() => {
                  setRevokeDialogError('');
                  setRevokeTarget(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" variant="danger" size="sm" disabled={revokePending}>
                {revokePending ? 'Revoking…' : 'Confirm Revoke'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
