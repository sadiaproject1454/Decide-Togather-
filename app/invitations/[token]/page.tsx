import { Suspense } from 'react';
import Link from 'next/link';
import { connection } from 'next/server';
import { logoutAction } from '@/app/actions/auth';
import { Badge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import { getWorkspaceInvitationSummary } from '@/app/lib/db';
import {
  buildSafeInvitationReturnPath,
  parseRawInvitationToken,
} from '@/app/lib/invitations';
import { createClient } from '@/app/lib/supabase/server';
import type { InvitationPreviewState, WorkspaceRole } from '@/app/lib/types';
import AcceptInvitationForm from './AcceptInvitationForm';

const STATUS_BADGE: Record<
  Exclude<InvitationPreviewState, 'unavailable' | 'unverified_email'>,
  { label: string; color: 'yellow' | 'green' | 'red' | 'gray' }
> = {
  pending: { label: 'Pending', color: 'yellow' },
  accepted: { label: 'Accepted', color: 'green' },
  revoked: { label: 'Revoked', color: 'red' },
  expired: { label: 'Expired', color: 'gray' },
};

function formatExpirationDate(isoDate: string | null): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function InvitationLoadingCard() {
  return (
    <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 space-y-4">
      <div className="w-12 h-12 rounded-full bg-gray-100 animate-pulse mx-auto" />
      <div className="h-6 w-48 bg-gray-200 rounded animate-pulse mx-auto" />
      <div className="h-4 w-full bg-gray-100 rounded animate-pulse" />
      <div className="h-24 w-full bg-gray-50 border border-gray-100 rounded-xl animate-pulse" />
      <div className="h-10 w-full bg-gray-100 rounded-lg animate-pulse" />
    </div>
  );
}

function InvitationDetailsBox({
  workspaceName,
  role,
  status,
  expiresAt,
}: {
  workspaceName: string | null;
  role: WorkspaceRole | null;
  status: Exclude<InvitationPreviewState, 'unavailable' | 'unverified_email'>;
  expiresAt: string | null;
}) {
  const statusBadge = STATUS_BADGE[status];
  const formattedExpiry = formatExpirationDate(expiresAt);

  return (
    <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 text-left space-y-2.5 my-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-gray-500">Workspace</span>
        <span className="text-sm font-semibold text-gray-900 truncate max-w-[220px]">
          {workspaceName ?? 'Workspace'}
        </span>
      </div>

      {role && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-gray-500">Assigned role</span>
          <Badge
            label={role === 'admin' ? 'Admin' : 'Member'}
            color={role === 'admin' ? 'indigo' : 'gray'}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-gray-500">Status</span>
        <Badge label={statusBadge.label} color={statusBadge.color} />
      </div>

      {formattedExpiry && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-gray-500">
            {status === 'expired' ? 'Expired on' : 'Expires on'}
          </span>
          <span className="text-xs font-medium text-gray-700">{formattedExpiry}</span>
        </div>
      )}
    </div>
  );
}

async function InvitationContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ token: string }>;
}) {
  await connection();
  const { token } = await paramsPromise;

  const validToken = parseRawInvitationToken(token);
  const safeReturnPath = buildSafeInvitationReturnPath(validToken);

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  // Logged-out visitor: do NOT query invitation DB/RPC or expose invitation details
  if (authError || !user) {
    const loginHref = `/login?next=${encodeURIComponent(safeReturnPath)}`;
    const signupHref = `/signup?next=${encodeURIComponent(safeReturnPath)}`;

    return (
      <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 text-center">
        <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-4">
          ✉️
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Workspace Invitation</h1>
        <p className="text-sm text-gray-500 leading-relaxed mb-6">
          Sign in or create an account with your invited email address to preview and accept this
          workspace invitation.
        </p>

        <div className="space-y-3">
          <Button href={loginHref} fullWidth>
            Log in to Continue
          </Button>
          <Button href={signupHref} variant="outline" fullWidth>
            Create an Account
          </Button>
          <Button href="/" variant="ghost" fullWidth>
            Back to Home
          </Button>
        </div>
      </div>
    );
  }

  // Authenticated visitor: query ONLY via SECURITY DEFINER summary RPC
  const preview = await getWorkspaceInvitationSummary(validToken ?? '');

  if (preview.error) {
    return (
      <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 text-center">
        <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-4">
          ⚠️
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Unable to Load Invitation</h1>
        <p className="text-sm text-gray-500 leading-relaxed mb-6">{preview.error}</p>
        <div className="space-y-3">
          <Button href="/dashboard" fullWidth>
            Go to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  if (preview.state === 'unverified_email') {
    return (
      <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 text-center">
        <div className="w-12 h-12 bg-yellow-50 text-yellow-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-4">
          🔒
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Verify Your Email Address</h1>
        <p className="text-sm text-gray-500 leading-relaxed mb-6">
          Your email address must be verified before you can view or accept a workspace invitation.
        </p>
        <div className="space-y-3">
          <Button href="/auth/verify-email" fullWidth>
            Email Verification Help
          </Button>
          <Button href="/dashboard" variant="outline" fullWidth>
            Go to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  if (preview.state === 'unavailable') {
    return (
      <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 text-center">
        <div className="w-12 h-12 bg-gray-100 text-gray-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-4">
          ✉️
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Invitation Unavailable</h1>
        <p className="text-sm text-gray-500 leading-relaxed mb-4">
          This invitation link is invalid, no longer exists, or is restricted to a different email
          address.
        </p>
        {user.email && (
          <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 mb-6">
            Currently signed in as <strong className="text-gray-800">{user.email}</strong>. If you
            received this link at another email address, sign out and log in with that verified
            account.
          </p>
        )}
        <div className="space-y-3">
          <form action={logoutAction}>
            <Button type="submit" variant="outline" fullWidth>
              Sign Out to Switch Account
            </Button>
          </form>
          <Button href="/dashboard" fullWidth>
            Go to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  if (preview.state === 'accepted') {
    return (
      <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 text-center">
        <div className="w-12 h-12 bg-green-50 text-green-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-4">
          ✅
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Invitation Already Accepted</h1>
        <p className="text-sm text-gray-500 leading-relaxed">
          This invitation has already been used to join{' '}
          <strong className="text-gray-800">{preview.workspaceName ?? 'this workspace'}</strong>.
        </p>

        <InvitationDetailsBox
          workspaceName={preview.workspaceName}
          role={preview.role}
          status="accepted"
          expiresAt={preview.expiresAt}
        />

        <div className="space-y-3">
          <Button href="/workspaces" fullWidth>
            Go to Workspaces
          </Button>
          <Button href="/dashboard" variant="outline" fullWidth>
            Go to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  if (preview.state === 'revoked') {
    return (
      <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 text-center">
        <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-4">
          🚫
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Invitation Revoked</h1>
        <p className="text-sm text-gray-500 leading-relaxed">
          This invitation was revoked by a workspace admin and can no longer be accepted.
        </p>

        <InvitationDetailsBox
          workspaceName={preview.workspaceName}
          role={preview.role}
          status="revoked"
          expiresAt={preview.expiresAt}
        />

        <div className="space-y-3">
          <Button href="/workspaces" fullWidth>
            Go to Workspaces
          </Button>
          <Button href="/dashboard" variant="outline" fullWidth>
            Go to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  if (preview.state === 'expired') {
    return (
      <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 text-center">
        <div className="w-12 h-12 bg-gray-100 text-gray-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-4">
          ⏳
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Invitation Expired</h1>
        <p className="text-sm text-gray-500 leading-relaxed">
          This invitation has expired. Ask a workspace admin to generate a new invitation link.
        </p>

        <InvitationDetailsBox
          workspaceName={preview.workspaceName}
          role={preview.role}
          status="expired"
          expiresAt={preview.expiresAt}
        />

        <div className="space-y-3">
          <Button href="/workspaces" fullWidth>
            Go to Workspaces
          </Button>
          <Button href="/dashboard" variant="outline" fullWidth>
            Go to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  // Pending valid invitation
  return (
    <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 text-center">
      <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-4">
        🤝
      </div>
      <h1 className="text-2xl font-bold text-gray-900 mb-2">You&apos;re Invited!</h1>
      <p className="text-sm text-gray-500 leading-relaxed">
        You have been invited to collaborate in{' '}
        <strong className="text-gray-900">{preview.workspaceName ?? 'a workspace'}</strong> on
        Decide Together.
      </p>

      <InvitationDetailsBox
        workspaceName={preview.workspaceName}
        role={preview.role}
        status="pending"
        expiresAt={preview.expiresAt}
      />

      {validToken && (
        <AcceptInvitationForm rawToken={validToken} alreadyMember={preview.alreadyMember} />
      )}

      <div className="mt-4">
        <Button href="/dashboard" variant="ghost" fullWidth>
          Cancel &amp; Go to Dashboard
        </Button>
      </div>
    </div>
  );
}

export default function InvitationPage(props: { params: Promise<{ token: string }> }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link href="/" className="inline-flex items-center gap-2 font-bold text-gray-900 text-xl">
          <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center">
            <span className="text-white font-bold">D</span>
          </div>
          Decide Together
        </Link>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <Suspense fallback={<InvitationLoadingCard />}>
          <InvitationContent paramsPromise={props.params} />
        </Suspense>
      </div>
    </div>
  );
}
