import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PDFDocument } from 'pdf-lib';

// Allow Node ESM loader to resolve Next.js extensionless TS imports inside app/ during tests.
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

const { buildDecisionReportData, generateReportPdfFilename } = await import(
  '../app/lib/decision-report.ts'
);
const { generateDecisionReportPdf, sanitizePdfText } = await import(
  '../app/lib/decision-report-pdf.ts'
);

function makeBaseDecision(overrides = {}) {
  return {
    id: 42,
    workspace_id: 7,
    created_by: 'user-owner',
    title: 'Select Cloud Database Provider 🚀',
    description: 'Evaluate managed Postgres options for production workloads.',
    status: 'voting',
    deadline: '2026-12-31T00:00:00.000Z',
    created_at: '2026-12-01T10:00:00.000Z',
    options: [
      {
        id: 1,
        decision_id: 42,
        label: 'Supabase Postgres',
        votes: 4,
        legacy_votes: 1,
        created_at: '2026-12-01T10:05:00.000Z',
      },
      {
        id: 2,
        decision_id: 42,
        label: 'RDS Postgres',
        votes: 1,
        legacy_votes: 0,
        created_at: '2026-12-01T10:06:00.000Z',
      },
    ],
    ...overrides,
  };
}

test('builds complete report data for multiple options, evidence, pros/cons, and non-finalized state', () => {
  const report = buildDecisionReportData({
    decision: makeBaseDecision(),
    workspaceName: 'Engineering Core',
    creatorName: 'Dana Lee',
    eligibleMemberCount: 6,
    activeFinalization: null,
    finalizationHistory: [],
    finalizationLoadError: null,
    evidence: [
      {
        id: 11,
        decision_id: 42,
        workspace_id: 7,
        title: 'Supabase Postgres latency benchmark',
        description: 'Measured p95 latency on Supabase Postgres under load.',
        source_urls: ['https://example.com/supabase-bench'],
        created_by: 'user-owner',
        created_at: '2026-12-02T12:00:00.000Z',
        updated_at: '2026-12-02T12:00:00.000Z',
        creatorName: 'Dana Lee',
        canManage: true,
      },
    ],
    optionPoints: [
      {
        id: 101,
        decision_id: 42,
        decision_option_id: 1,
        workspace_id: 7,
        type: 'pro',
        content: 'Built-in Auth and RLS integration',
        created_by: 'user-owner',
        created_at: '2026-12-02T13:00:00.000Z',
        updated_at: '2026-12-02T13:00:00.000Z',
        creatorName: 'Dana Lee',
        canManage: true,
      },
      {
        id: 102,
        decision_id: 42,
        decision_option_id: 1,
        workspace_id: 7,
        type: 'con',
        content: 'Higher tier required for dedicated compute',
        created_by: 'user-2',
        created_at: '2026-12-02T13:05:00.000Z',
        updated_at: '2026-12-02T13:05:00.000Z',
        creatorName: 'Alex Kim',
        canManage: false,
      },
    ],
    activities: [
      {
        id: 2,
        workspace_id: 7,
        decision_id: 42,
        actor_id: 'user-owner',
        actorName: 'Dana Lee',
        activity_type: 'evidence_added',
        category: 'evidence',
        summary: 'Added evidence "Supabase Postgres latency benchmark"',
        metadata: {},
        created_at: '2026-12-02T12:00:00.000Z',
      },
      {
        id: 1,
        workspace_id: 7,
        decision_id: 42,
        actor_id: 'user-owner',
        actorName: 'Dana Lee',
        activity_type: 'decision_created',
        category: 'decision',
        summary: 'Created decision',
        metadata: {},
        created_at: '2026-12-01T10:00:00.000Z',
      },
    ],
    activitiesLoadError: null,
    generatedAt: new Date('2026-12-19T14:00:00.000Z'),
  });

  assert.equal(report.brandName, 'Decide Together');
  assert.equal(report.overview.statusLabel, 'Voting Open');
  assert.equal(report.optionsComparison.length, 2);
  assert.equal(report.optionsComparison[0].label, 'Supabase Postgres');
  assert.equal(report.optionsComparison[0].prosCount, 1);
  assert.equal(report.optionsComparison[0].consCount, 1);
  assert.deepEqual(report.optionsComparison[0].prosDetails, [
    'Built-in Auth and RLS integration',
  ]);
  assert.equal(report.votingResults.eligibleMembers, 6);
  // Active votes = (4 - 1) + (1 - 0) = 4
  assert.equal(report.votingResults.membersVoted, 4);
  assert.equal(report.votingResults.membersNotVoted, 2);
  assert.equal(report.votingResults.legacyVotesCount, 1);
  assert.equal(report.evidenceSummary.items[0].associatedOptions[0], 'Supabase Postgres');
  assert.equal(report.finalDecision.isFinalized, false);
  assert.match(report.finalDecision.summaryNote, /still open/i);
  assert.match(report.smartInsights.disclaimer, /not guaranteed, objective, or binding/i);
  // History sorted chronologically (id 1 first, id 2 second)
  assert.deepEqual(
    report.history.entries.map((e) => e.id),
    [1, 2]
  );

  // Secret ballot privacy: report JSON never contains voter UUIDs or individual vote rows
  const serialized = JSON.stringify(report);
  assert.ok(!serialized.includes('decision_votes'));
  assert.ok(!serialized.includes('user_id'));
});

test('handles decisions with no votes, empty data, and partial load errors cleanly', () => {
  const report = buildDecisionReportData({
    decision: makeBaseDecision({
      description: '',
      deadline: null,
      status: 'open',
      options: [],
    }),
    workspaceName: 'Empty Workspace',
    creatorName: 'Alex',
    eligibleMemberCount: null,
    activeFinalization: null,
    finalizationHistory: [],
    finalizationLoadError: 'Finalization table unavailable.',
    evidence: [],
    optionPoints: [],
    activities: [],
    activitiesLoadError: 'Activity history unavailable.',
    generatedAt: new Date('2026-12-19T14:00:00.000Z'),
  });

  assert.equal(report.decisionDescription, 'No description provided.');
  assert.equal(report.overview.deadlineFormatted, 'No deadline set');
  assert.equal(report.optionsComparison.length, 0);
  assert.equal(report.votingResults.eligibleMembers, null);
  assert.equal(report.votingResults.membersVoted, 0);
  assert.equal(report.finalDecision.loadError, 'Finalization table unavailable.');
  assert.equal(report.history.loadError, 'Activity history unavailable.');
});

test('generates valid multi-page PDF for finalized long decision and sanitizes unsupported glyphs', async () => {
  const longDescription = Array.from(
    { length: 45 },
    (_, i) =>
      `Paragraph ${i + 1}: Comprehensive evaluation of latency, failover SLAs, compliance, and team operational readiness — including unicode dash, smart “quotes”, and emoji ✅.`
  ).join('\n');

  const manyActivities = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    workspace_id: 7,
    decision_id: 42,
    actor_id: 'user-owner',
    actorName: 'Dana Lee',
    activity_type: 'decision_updated',
    category: 'decision',
    summary: `Updated evaluation checkpoint #${i + 1} for vendor compliance matrix`,
    metadata: {},
    created_at: `2026-12-${String((i % 28) + 1).padStart(2, '0')}T10:00:00.000Z`,
  }));

  const report = buildDecisionReportData({
    decision: makeBaseDecision({
      status: 'closed',
      description: longDescription,
    }),
    workspaceName: 'Platform Team',
    creatorName: 'Dana Lee',
    eligibleMemberCount: 5,
    activeFinalization: {
      id: 9,
      workspace_id: 7,
      decision_id: 42,
      selected_option_id: 1,
      selected_option_label: 'Supabase Postgres',
      explanation: 'Selected for RLS enforcement and team familiarity.',
      finalized_by: 'user-owner',
      finalizedByName: 'Dana Lee',
      finalized_at: '2026-12-18T15:30:00.000Z',
      is_active: true,
      reopened_at: null,
      reopened_by: null,
      reopenedByName: null,
      reopen_reason: null,
    },
    finalizationHistory: [],
    evidence: [],
    optionPoints: [],
    activities: manyActivities,
    generatedAt: new Date('2026-12-19T14:00:00.000Z'),
  });

  assert.equal(report.finalDecision.isFinalized, true);
  assert.equal(report.finalDecision.winningOption, 'Supabase Postgres');

  const pdfBytes = await generateDecisionReportPdf(report);
  assert.ok(pdfBytes instanceof Uint8Array);
  assert.ok(pdfBytes.byteLength > 2000);

  // Confirm valid PDF signature and multiple pages generated via pdf-lib parser
  const header = Buffer.from(pdfBytes.slice(0, 7)).toString('ascii');
  assert.match(header, /^%PDF-1\./);

  const parsedDoc = await PDFDocument.load(pdfBytes);
  assert.ok(parsedDoc.getPageCount() >= 2);
});

test('sanitizePdfText normalizes punctuation and strips unsupported emoji safely', () => {
  const cleaned = sanitizePdfText('Title 🚀 — “Best” Option → A');
  assert.equal(cleaned, 'Title  - "Best" Option -> A');

  const filename = generateReportPdfFilename('Cloud DB / Migration? 🚀', 42);
  assert.equal(filename, 'decide-together-decision-42-cloud-db-migration.pdf');
});
