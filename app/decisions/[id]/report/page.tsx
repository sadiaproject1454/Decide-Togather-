import { Suspense } from 'react';
import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import { requireUser } from '@/app/lib/auth';
import { getDecisionDetails } from '@/app/lib/db';
import { buildDecisionReportData } from '@/app/lib/decision-report';
import DecisionPrintReportClient from './DecisionPrintReportClient';

async function DecisionReportContent({
  paramsPromise,
  searchParamsPromise,
}: {
  paramsPromise: Promise<{ id: string }>;
  searchParamsPromise: Promise<{ print?: string }>;
}) {
  await connection();
  const currentUser = await requireUser();
  const [{ id }, searchParams] = await Promise.all([
    paramsPromise,
    searchParamsPromise,
  ]);
  const decisionId = Number(id);

  if (!Number.isInteger(decisionId) || decisionId <= 0) {
    notFound();
  }

  const details = await getDecisionDetails(decisionId, currentUser.id, {
    activityLimit: null,
  });

  if (!details) {
    notFound();
  }

  const reportData = buildDecisionReportData({
    decision: details.decision,
    workspaceName: details.workspaceName,
    creatorName: details.creatorName,
    eligibleMemberCount: details.eligibleMemberCount,
    activeFinalization: details.activeFinalization,
    finalizationHistory: details.finalizationHistory,
    finalizationLoadError: details.finalizationLoadError,
    evidence: details.evidence,
    optionPoints: details.optionPoints,
    activities: details.activities,
    activitiesLoadError: details.activitiesLoadError,
  });

  return (
    <DecisionPrintReportClient
      report={reportData}
      autoPrint={searchParams?.print === '1'}
    />
  );
}

export default function DecisionReportPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ print?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-sm text-gray-500">
          Preparing printable decision report…
        </div>
      }
    >
      <DecisionReportContent
        paramsPromise={props.params}
        searchParamsPromise={props.searchParams}
      />
    </Suspense>
  );
}
