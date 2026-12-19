import assert from 'node:assert/strict';
import test from 'node:test';
import { computeDecisionSmartInsights } from '../app/lib/decision-insights.ts';

function makeOption(id, label, votes, legacyVotes = 0) {
  return {
    id,
    decision_id: 100,
    label,
    votes,
    legacy_votes: legacyVotes,
    created_at: '2026-12-01T00:00:00.000Z',
  };
}

function makeEvidence(id, title, description, sourceUrls = ['https://example.com']) {
  return {
    id,
    decision_id: 100,
    workspace_id: 1,
    created_by: 'user-1',
    title,
    description,
    source_urls: sourceUrls,
    created_at: '2026-12-01T00:00:00.000Z',
    creatorName: 'Alex',
  };
}

function makePoint(id, decisionOptionId, type, content) {
  return {
    id,
    workspace_id: 1,
    decision_id: 100,
    decision_option_id: decisionOptionId,
    type,
    content,
    created_by: 'user-1',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    creatorName: 'Alex',
    canManage: true,
  };
}

test('handles decision with no options safely', () => {
  const result = computeDecisionSmartInsights({
    options: [],
    status: 'open',
    evidence: [],
    optionPoints: [],
    eligibleMemberCount: 4,
    activeFinalization: null,
  });

  assert.equal(result.totalVotes, 0);
  assert.equal(result.comparisons.length, 0);
  assert.equal(result.recommendation.status, 'no_options');
  assert.equal(result.participation.eligibleMembers, 4);
  assert.equal(result.participation.membersVoted, 0);
  assert.equal(result.participation.membersNotVoted, 4);
  assert.equal(result.participation.participationPercentage, 0);
});

test('handles zero votes with no_votes, missing_evidence, and missing_pros_cons warnings', () => {
  const result = computeDecisionSmartInsights({
    options: [makeOption(1, 'PostgreSQL', 0), makeOption(2, 'MongoDB', 0)],
    status: 'open',
    evidence: [],
    optionPoints: [makePoint(1, 1, 'pro', 'Strong ACID guarantees')],
    eligibleMemberCount: 5,
    activeFinalization: null,
  });

  assert.equal(result.totalVotes, 0);
  assert.equal(result.recommendation.status, 'no_votes');
  assert.match(result.recommendation.disclaimer, /Analytical suggestion only/i);
  assert.equal(result.comparisons[0].percentage, 0);
  assert.equal(result.evidenceStrength.coverageLevel, 'none');

  const warningIds = result.warnings.map((w) => w.id);
  assert.ok(warningIds.includes('no_votes'));
  assert.ok(warningIds.includes('missing_evidence'));
  assert.ok(warningIds.includes('missing_pros_cons'));
  assert.ok(!warningIds.includes('low_participation'));
});

test('computes side-by-side comparison, evidence mentions, participation, and low participation warning', () => {
  const result = computeDecisionSmartInsights({
    options: [
      makeOption(1, 'PostgreSQL', 3, 0),
      makeOption(2, 'MySQL', 1, 0),
    ],
    status: 'voting',
    evidence: [
      makeEvidence(
        10,
        'PostgreSQL benchmark report',
        'PostgreSQL handled complex joins 2x faster.',
        ['https://example.com/bench']
      ),
    ],
    optionPoints: [
      makePoint(1, 1, 'pro', 'Rich indexing support'),
      makePoint(2, 1, 'pro', 'Strict data integrity'),
      makePoint(3, 1, 'con', 'Vertical scaling cost'),
      makePoint(4, 2, 'pro', 'Simple replication'),
      makePoint(5, 2, 'con', 'Fewer JSON indexing options'),
    ],
    eligibleMemberCount: 10,
    activeFinalization: null,
  });

  assert.equal(result.totalVotes, 4);
  assert.equal(result.participation.eligibleMembers, 10);
  assert.equal(result.participation.membersVoted, 4);
  assert.equal(result.participation.membersNotVoted, 6);
  assert.equal(result.participation.participationPercentage, 40);

  const pg = result.comparisons.find((c) => c.optionId === 1);
  const mysql = result.comparisons.find((c) => c.optionId === 2);
  assert.ok(pg && mysql);
  assert.equal(pg.percentage, 75);
  assert.equal(pg.prosCount, 2);
  assert.equal(pg.consCount, 1);
  assert.equal(pg.evidenceCount, 1);
  assert.equal(pg.isLeading, true);
  assert.equal(mysql.evidenceCount, 0);

  assert.equal(result.evidenceStrength.coverageLevel, 'limited');
  assert.equal(result.evidenceStrength.totalSourceUrlsCount, 1);
  assert.equal(result.recommendation.status, 'leading');
  assert.equal(result.recommendation.leadingOptionLabel, 'PostgreSQL');
  assert.ok(result.recommendation.advantages.includes('Rich indexing support'));
  assert.ok(result.recommendation.disadvantages.includes('Vertical scaling cost'));

  const warningIds = result.warnings.map((w) => w.id);
  assert.ok(warningIds.includes('low_participation'));
  assert.ok(warningIds.includes('missing_evidence'));
  assert.ok(!warningIds.includes('missing_pros_cons'));
});

test('detects ties and close vote margins accurately', () => {
  const tieResult = computeDecisionSmartInsights({
    options: [makeOption(1, 'Option Alpha', 3), makeOption(2, 'Option Beta', 3)],
    status: 'voting',
    evidence: [
      makeEvidence(1, 'Option Alpha study', 'Notes on Option Alpha'),
      makeEvidence(2, 'Option Beta study', 'Notes on Option Beta'),
    ],
    optionPoints: [
      makePoint(1, 1, 'pro', 'Lower cost'),
      makePoint(2, 1, 'con', 'Slower setup'),
      makePoint(3, 2, 'pro', 'Faster setup'),
      makePoint(4, 2, 'con', 'Higher cost'),
    ],
    eligibleMemberCount: 6,
    activeFinalization: null,
  });

  assert.equal(tieResult.recommendation.status, 'tie');
  assert.equal(tieResult.recommendation.leadingOptionId, null);
  assert.equal(tieResult.evidenceStrength.coverageLevel, 'strong');
  assert.ok(tieResult.warnings.some((w) => w.id === 'tied_or_close_votes'));

  const closeResult = computeDecisionSmartInsights({
    options: [makeOption(1, 'Option Alpha', 6), makeOption(2, 'Option Beta', 5)],
    status: 'voting',
    evidence: [],
    optionPoints: [],
    eligibleMemberCount: 12,
    activeFinalization: null,
  });

  const closeWarning = closeResult.warnings.find((w) => w.id === 'tied_or_close_votes');
  assert.ok(closeWarning);
  assert.match(closeWarning.description, /only 1 vote/i);
});

test('handles finalized decisions and separates legacy votes from active member participation', () => {
  const result = computeDecisionSmartInsights({
    options: [makeOption(1, 'Vendor X', 5, 2), makeOption(2, 'Vendor Y', 2, 0)],
    status: 'closed',
    evidence: [
      makeEvidence(1, 'Vendor X contract review', 'Vendor X terms checked.'),
      makeEvidence(2, 'Vendor Y quote', 'Vendor Y pricing checked.'),
    ],
    optionPoints: [
      makePoint(1, 1, 'pro', 'SLA guarantees'),
      makePoint(2, 1, 'con', 'Annual lock-in'),
      makePoint(3, 2, 'pro', 'Monthly billing'),
      makePoint(4, 2, 'con', 'No SLA'),
    ],
    eligibleMemberCount: 6,
    activeFinalization: {
      id: 99,
      workspace_id: 1,
      decision_id: 100,
      selected_option_id: 1,
      selected_option_label: 'Vendor X',
      explanation: 'Best enterprise reliability.',
      finalized_by: 'admin-1',
      finalizedByName: 'Sam',
      finalized_at: '2026-12-10T10:00:00.000Z',
      is_active: true,
      reopened_by: null,
      reopenedByName: null,
      reopened_at: null,
      reopen_reason: null,
    },
  });

  assert.equal(result.isFinalized, true);
  assert.equal(result.totalVotes, 7);
  assert.equal(result.participation.legacyVotesCount, 2);
  // Active votes = (5 - 2) + (2 - 0) = 5 out of 6 eligible members
  assert.equal(result.participation.membersVoted, 5);
  assert.equal(result.participation.membersNotVoted, 1);
  assert.equal(result.participation.participationPercentage, 83.3);

  assert.equal(result.recommendation.status, 'finalized');
  assert.equal(result.recommendation.leadingOptionId, 1);
  assert.ok(result.warnings.some((w) => w.id === 'already_finalized'));
  assert.equal(result.comparisons[0].isFinalizedSelection, true);
});
