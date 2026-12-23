import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PDFDocument } from 'pdf-lib';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !path.extname(specifier) &&
      context.parentURL
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const tsCandidate = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(tsCandidate)) {
        return { url: pathToFileURL(tsCandidate).href, shortCircuit: true };
      }
    }
    if (specifier.startsWith('@/')) {
      const tsCandidate = path.resolve(REPO_ROOT, `${specifier.slice(2)}.ts`);
      if (fs.existsSync(tsCandidate)) {
        return { url: pathToFileURL(tsCandidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { computeDecisionResults } = await import('../app/lib/decision-results.ts');
const { computeDecisionSmartInsights } = await import('../app/lib/decision-insights.ts');
const { buildDecisionReportData } = await import('../app/lib/decision-report.ts');
const { generateDecisionReportPdf } = await import('../app/lib/decision-report-pdf.ts');
const { computeWorkspaceAnalytics } = await import('../app/lib/workspace-analytics.ts');
const { computeActionItemsProgress, getActionItemDeadlineInfo } = await import(
  '../app/lib/action-items.ts'
);
const {
  countUnreadNotifications,
  filterNotifications,
  sanitizeNotificationTargetPath,
} = await import('../app/lib/notifications.ts');
const { getSafeRedirectPath, buildAuthRouteWithNext } = await import(
  '../app/lib/redirect.ts'
);
const { getSafeHttpUrl, validateEvidenceInputs } = await import(
  '../app/lib/evidence-validation.ts'
);

test('integrates Owner -> Member voting, insights, finalization, report PDF, analytics, tasks, and notifications', async () => {
  const decision = {
    id: 101,
    workspace_id: 9,
    created_by: 'owner-uuid',
    title: 'Adopt Monorepo Architecture',
    description: 'Decide between Turborepo and separate repositories.',
    status: 'closed',
    deadline: '2026-12-28T00:00:00.000Z',
    created_at: '2026-12-10T08:00:00.000Z',
    options: [
      {
        id: 1,
        decision_id: 101,
        label: 'Turborepo',
        votes: 3,
        legacy_votes: 0,
        created_at: '2026-12-10T08:05:00.000Z',
      },
      {
        id: 2,
        decision_id: 101,
        label: 'Separate Repos',
        votes: 1,
        legacy_votes: 0,
        created_at: '2026-12-10T08:06:00.000Z',
      },
    ],
  };

  const activeFinalization = {
    id: 50,
    workspace_id: 9,
    decision_id: 101,
    selected_option_id: 1,
    selected_option_label: 'Turborepo',
    explanation: 'Shared UI packages and atomic PRs reduce coordination overhead.',
    finalized_by: 'owner-uuid',
    finalizedByName: 'Workspace Owner',
    finalized_at: '2026-12-20T16:00:00.000Z',
    is_active: true,
    reopened_at: null,
    reopened_by: null,
    reopenedByName: null,
    reopen_reason: null,
  };

  const decisionWithFin = { ...decision, activeFinalization };

  const evidence = [
    {
      id: 7,
      decision_id: 101,
      workspace_id: 9,
      title: 'Turborepo remote caching metrics',
      description: 'Turborepo cut CI build times by 42%.',
      source_urls: ['https://example.com/turborepo-ci'],
      created_by: 'owner-uuid',
      created_at: '2026-12-11T10:00:00.000Z',
      updated_at: '2026-12-11T10:00:00.000Z',
      creatorName: 'Workspace Owner',
      canManage: true,
    },
  ];

  const optionPoints = [
    {
      id: 11,
      decision_id: 101,
      decision_option_id: 1,
      workspace_id: 9,
      type: 'pro',
      content: 'Single lint and TypeScript pipeline',
      created_by: 'member-uuid',
      created_at: '2026-12-12T09:00:00.000Z',
      updated_at: '2026-12-12T09:00:00.000Z',
      creatorName: 'Team Member',
      canManage: false,
    },
    {
      id: 12,
      decision_id: 101,
      decision_option_id: 1,
      workspace_id: 9,
      type: 'con',
      content: 'Requires initial CI caching configuration',
      created_by: 'owner-uuid',
      created_at: '2026-12-12T09:10:00.000Z',
      updated_at: '2026-12-12T09:10:00.000Z',
      creatorName: 'Workspace Owner',
      canManage: true,
    },
  ];

  const activities = [
    {
      id: 1,
      workspace_id: 9,
      decision_id: 101,
      decisionTitle: decision.title,
      actor_id: 'owner-uuid',
      actorName: 'Workspace Owner',
      activity_type: 'decision_created',
      category: 'decision',
      summary: 'Created decision "Adopt Monorepo Architecture"',
      metadata: {},
      created_at: '2026-12-10T08:00:00.000Z',
    },
    {
      id: 2,
      workspace_id: 9,
      decision_id: 101,
      decisionTitle: decision.title,
      actor_id: 'owner-uuid',
      actorName: 'Workspace Owner',
      activity_type: 'decision_finalized',
      category: 'finalization',
      summary: 'Finalized decision with "Turborepo"',
      metadata: {},
      created_at: '2026-12-20T16:00:00.000Z',
    },
  ];

  // 1. Voting results + Smart Insights parity
  const results = computeDecisionResults(decision.options, decision.status);
  assert.equal(results.totalVotes, 4);
  assert.equal(results.leadingOptions[0].optionId, 1);

  const insights = computeDecisionSmartInsights({
    options: decision.options,
    status: decision.status,
    evidence,
    optionPoints,
    eligibleMemberCount: 5,
    activeFinalization,
  });
  assert.equal(insights.recommendation.status, 'finalized');
  assert.equal(insights.participation.participationPercentage, 80);

  // 2. PDF Report parity & non-empty selectable PDF generation
  const report = buildDecisionReportData({
    decision: decisionWithFin,
    workspaceName: 'Core Platform',
    creatorName: 'Workspace Owner',
    eligibleMemberCount: 5,
    activeFinalization,
    finalizationHistory: [activeFinalization],
    evidence,
    optionPoints,
    activities,
    generatedAt: new Date('2026-12-23T14:00:00.000Z'),
  });
  assert.equal(report.finalDecision.winningOption, 'Turborepo');
  assert.equal(report.votingResults.participationPercentage, 80);

  const pdfBytes = await generateDecisionReportPdf(report);
  const parsedPdf = await PDFDocument.load(pdfBytes);
  assert.ok(parsedPdf.getPageCount() >= 1);

  // 3. Action Items deadlines + Workspace Analytics parity
  const actionRows = [
    { status: 'completed', due_date: '2026-12-20T00:00:00.000Z' },
    { status: 'in_progress', due_date: '2026-12-21T00:00:00.000Z' },
  ];
  const progress = computeActionItemsProgress(actionRows, '2026-12-23');
  assert.equal(progress.completed, 1);
  assert.equal(progress.overdue, 1);
  assert.equal(
    getActionItemDeadlineInfo('2026-12-21T00:00:00.000Z', 'in_progress', '2026-12-23')
      .state,
    'overdue'
  );

  const analytics = computeWorkspaceAnalytics({
    decisions: [decisionWithFin],
    eligibleMemberCount: 5,
    actionItemsProgress: progress,
    recentActivities: activities,
  });
  assert.equal(analytics.overview.finalizedDecisions, 1);
  assert.equal(analytics.voting.overallParticipationPercentage, 80);

  // 4. Invitation Auth Redirect Preservation & Notification Routing Security
  const inviteNext = buildAuthRouteWithNext(
    '/login',
    '/invitations/sampletoken1234567890abcdef'
  );
  assert.equal(
    inviteNext,
    '/login?next=%2Finvitations%2Fsampletoken1234567890abcdef'
  );
  assert.equal(getSafeRedirectPath('https://evil.example/redirect'), '/dashboard');
  assert.equal(
    sanitizeNotificationTargetPath('/decisions/101'),
    '/decisions/101'
  );
  assert.equal(
    sanitizeNotificationTargetPath('https://evil.example/steal'),
    '/notifications'
  );

  const sampleNotifications = [
    {
      id: 1,
      recipient_id: 'member-uuid',
      workspace_id: 9,
      decision_id: 101,
      action_item_id: null,
      invitation_id: null,
      actor_id: 'owner-uuid',
      notification_type: 'decision_finalized',
      title: 'Decision finalized',
      body: 'Final outcome selected: "Turborepo".',
      target_path: '/decisions/101',
      metadata: {},
      read_at: null,
      created_at: '2026-12-20T16:00:00.000Z',
    },
  ];
  assert.equal(countUnreadNotifications(sampleNotifications), 1);
  assert.equal(filterNotifications(sampleNotifications, 'decisions').length, 1);
});

test('enforces safe HTTP/HTTPS URL checks and blocks embedded credentials or script schemes', () => {
  assert.equal(getSafeHttpUrl('https://example.com/avatar.png'), 'https://example.com/avatar.png');
  assert.equal(getSafeHttpUrl('javascript:alert(1)'), null);
  assert.equal(getSafeHttpUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(getSafeHttpUrl('https://user:secret@example.com/phish'), null);

  const badEvidence = validateEvidenceInputs('Security Note', 'Test', [
    'https://user:pass@example.com/private',
  ]);
  assert.ok('error' in badEvidence);
  assert.match(badEvidence.error, /embedded credentials/i);
});
