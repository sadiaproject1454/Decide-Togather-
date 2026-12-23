import { Suspense } from 'react';
import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import AuthenticatedShell from '@/app/components/AuthenticatedShell';
import PageSkeleton from '@/app/components/PageSkeleton';
import { requireUser } from '@/app/lib/auth';
import { getDecisionDetails } from '@/app/lib/db';
import DecisionDetailClient from './DecisionDetailClient';

async function DecisionDetailContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ id: string }>;
}) {
  await connection();
  const currentUser = await requireUser();
  const { id } = await paramsPromise;
  const decisionId = Number(id);

  if (!Number.isInteger(decisionId) || decisionId <= 0) {
    notFound();
  }

  const data = await getDecisionDetails(decisionId, currentUser.id);
  if (!data) {
    notFound();
  }

  return (
    <AuthenticatedShell>
      <DecisionDetailClient
        decision={data.decision}
        currentUserId={currentUser.id}
        workspaceName={data.workspaceName}
        creatorName={data.creatorName}
        canManage={data.canManage}
        isWorkspaceAdmin={data.isWorkspaceAdmin}
        userVotedOptionId={data.userVotedOptionId}
        userVoteLoadError={data.userVoteLoadError}
        activeFinalization={data.activeFinalization}
        finalizationHistory={data.finalizationHistory}
        finalizationLoadError={data.finalizationLoadError}
        evidence={data.evidence}
        optionPoints={data.optionPoints}
        actionItems={data.actionItems}
        actionItemsLoadError={data.actionItemsLoadError}
        workspaceAssignees={data.workspaceAssignees}
        eligibleMemberCount={data.eligibleMemberCount}
        recentActivities={data.activities}
        activitiesLoadError={data.activitiesLoadError}
      />
    </AuthenticatedShell>
  );
}

export default function DecisionDetailPage(props: PageProps<'/decisions/[id]'>) {
  return (
    <Suspense fallback={<PageSkeleton variant="detail" label="Loading decision details" />}>
      <DecisionDetailContent paramsPromise={props.params} />
    </Suspense>
  );
}
