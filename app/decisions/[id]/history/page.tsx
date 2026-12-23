import { Suspense } from 'react';
import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import AuthenticatedShell from '@/app/components/AuthenticatedShell';
import PageSkeleton from '@/app/components/PageSkeleton';
import { requireUser } from '@/app/lib/auth';
import { getDecisionDetails } from '@/app/lib/db';
import DecisionHistoryClient from './DecisionHistoryClient';

async function DecisionHistoryContent({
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

  const data = await getDecisionDetails(decisionId, currentUser.id, {
    activityLimit: null,
  });
  if (!data) {
    notFound();
  }

  return (
    <AuthenticatedShell>
      <DecisionHistoryClient
        decision={data.decision}
        workspaceName={data.workspaceName}
        creatorName={data.creatorName}
        activeFinalization={data.activeFinalization}
        finalizationHistory={data.finalizationHistory}
        finalizationLoadError={data.finalizationLoadError}
        evidenceCount={data.evidence.length}
        optionPointsCount={data.optionPoints.length}
        actionItems={data.actionItems}
        actionItemsLoadError={data.actionItemsLoadError}
        activities={data.activities}
        activitiesLoadError={data.activitiesLoadError}
      />
    </AuthenticatedShell>
  );
}

export default function DecisionHistoryPage(props: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageSkeleton variant="detail" label="Loading decision history" />}>
      <DecisionHistoryContent paramsPromise={props.params} />
    </Suspense>
  );
}
