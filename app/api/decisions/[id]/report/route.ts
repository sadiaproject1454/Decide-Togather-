import { NextResponse } from 'next/server';
import { getDecisionDetails } from '@/app/lib/db';
import {
  buildDecisionReportData,
  generateReportPdfFilename,
} from '@/app/lib/decision-report';
import { generateDecisionReportPdf } from '@/app/lib/decision-report-pdf';
import { createClient } from '@/app/lib/supabase/server';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Authentication required to export decision reports.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { id } = await context.params;
  const decisionId = Number(id);

  if (!Number.isInteger(decisionId) || decisionId <= 0) {
    return NextResponse.json(
      { error: 'Invalid decision identifier.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Rely strictly on authenticated server-side Supabase RLS and membership scope.
  const details = await getDecisionDetails(decisionId, user.id, {
    activityLimit: null,
  });

  if (!details) {
    return NextResponse.json(
      { error: 'Decision not found or you do not have access to this workspace.' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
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

    const pdfBytes = await generateDecisionReportPdf(reportData);
    const filename = generateReportPdfFilename(
      reportData.decisionTitle,
      reportData.decisionId
    );

    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('Decision PDF report generation failed:', {
      decisionId,
      errorName: err instanceof Error ? err.name : 'UnknownError',
    });
    return NextResponse.json(
      { error: 'Unable to generate PDF report right now. Please try again.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
