import assert from 'node:assert/strict';
import test from 'node:test';
import { computeWorkspaceAnalytics } from '../app/lib/workspace-analytics.ts';

function makeProgress(overrides = {}) {
  return {
    total: 0,
    completed: 0,
    inProgress: 0,
    todo: 0,
    remaining: 0,
    overdue: 0,
    dueToday: 0,
    upcoming: 0,
    noDeadline: 0,
    completionPercentage: 0,
    ...overrides,
  };
}

function makeDecision({
  id,
  title = `Decision ${id}`,
  status = 'open',
  createdAt = `2026-12-0${id}T10:00:00.000Z`,
  options = [],
  finalizedAt = null,
}) {
  return {
    id,
    workspace_id: 1,
    created_by: 'owner-1',
    title,
    description: 'Description',
    status,
    deadline: null,
    created_at: createdAt,
    options,
    activeFinalization: finalizedAt
      ? {
          id: id * 10,
          workspace_id: 1,
          decision_id: id,
          selected_option_id: options[0]?.id ?? null,
          selected_option_label: options[0]?.label ?? 'Option A',
          explanation: 'Finalized reason',
          finalized_by: 'owner-1',
          finalizedByName: 'Owner',
          finalized_at: finalizedAt,
          is_active: true,
          reopened_at: null,
          reopened_by: null,
          reopenedByName: null,
          reopen_reason: null,
        }
      : null,
  };
}

function makeOption(id, votes, legacyVotes = 0) {
  return {
    id,
    decision_id: 1,
    label: `Option ${id}`,
    votes,
    legacy_votes: legacyVotes,
    created_at: '2026-12-01T00:00:00.000Z',
  };
}

test('handles empty workspace with no decisions, no tasks, and owner-only membership', () => {
  const result = computeWorkspaceAnalytics({
    decisions: [],
    eligibleMemberCount: 1,
    actionItemsProgress: makeProgress(),
    recentActivities: [],
  });

  assert.equal(result.overview.totalDecisions, 0);
  assert.equal(result.overview.activeDecisions, 0);
  assert.equal(result.overview.finalizedDecisions, 0);
  assert.equal(result.overview.pendingDecisions, 0);
  assert.equal(result.overview.totalMembers, 1);
  assert.equal(result.overview.actionItems.total, 0);

  assert.equal(result.decisions.completionPercentage, 0);
  assert.equal(result.decisions.recentlyCreated.length, 0);
  assert.equal(result.decisions.recentlyFinalized.length, 0);

  assert.equal(result.voting.decisionsWithOptionsCount, 0);
  assert.equal(result.voting.overallParticipationPercentage, null);
  assert.equal(result.voting.decisionsWithLowParticipation.length, 0);
  assert.equal(result.voting.decisionsWithNoVotes.length, 0);
});

test('owner-only workspace with zero-vote decision flags zero votes without false low-turnout alert', () => {
  const d1 = makeDecision({
    id: 1,
    status: 'voting',
    options: [makeOption(10, 0), makeOption(11, 0)],
  });

  const result = computeWorkspaceAnalytics({
    decisions: [d1],
    eligibleMemberCount: 1,
    actionItemsProgress: makeProgress(),
  });

  assert.equal(result.voting.decisionsWithNoVotes.length, 1);
  assert.equal(result.voting.decisionsWithNoVotes[0].decisionId, 1);
  assert.equal(result.decisions.awaitingParticipation.length, 1);
  // Requires 2+ eligible members to trigger low participation warning
  assert.equal(result.voting.decisionsWithLowParticipation.length, 0);
});

test('accurately computes finalized, active, closed-unfinalized, voting participation, and legacy vote separation', () => {
  const dFinalized = makeDecision({
    id: 1,
    title: 'Choose API Gateway',
    status: 'closed',
    createdAt: '2026-12-01T10:00:00.000Z',
    finalizedAt: '2026-12-05T15:00:00.000Z',
    options: [makeOption(1, 5, 1), makeOption(2, 1, 0)], // 6 combined, 1 legacy, 5 active
  });

  const dLowTurnout = makeDecision({
    id: 2,
    title: 'Select Monitoring Tool',
    status: 'voting',
    createdAt: '2026-12-03T10:00:00.000Z',
    options: [makeOption(3, 1, 0), makeOption(4, 0, 0)], // 1 active out of 5 members = 20%
  });

  const dZeroVotes = makeDecision({
    id: 3,
    title: 'Draft Retention Policy',
    status: 'open',
    createdAt: '2026-12-04T10:00:00.000Z',
    options: [makeOption(5, 0, 0), makeOption(6, 0, 0)], // 0 out of 5 = 0%
  });

  const dClosedUnfinalized = makeDecision({
    id: 4,
    title: 'Archived Exploration',
    status: 'closed',
    createdAt: '2026-12-02T10:00:00.000Z',
    options: [makeOption(7, 4, 0), makeOption(8, 1, 0)], // 5 active
  });

  const result = computeWorkspaceAnalytics({
    decisions: [dFinalized, dLowTurnout, dZeroVotes, dClosedUnfinalized],
    eligibleMemberCount: 5,
    actionItemsProgress: makeProgress({
      total: 4,
      completed: 2,
      inProgress: 1,
      todo: 1,
      remaining: 2,
      overdue: 1,
      dueToday: 1,
      completionPercentage: 50,
    }),
  });

  assert.equal(result.overview.totalDecisions, 4);
  assert.equal(result.overview.finalizedDecisions, 1);
  assert.equal(result.overview.activeDecisions, 2); // id 2 (voting) + id 3 (open)
  assert.equal(result.overview.openDecisions, 1);
  assert.equal(result.overview.votingDecisions, 1);
  assert.equal(result.overview.closedWithoutFinalization, 1);
  assert.equal(result.overview.pendingDecisions, 3); // total - finalized
  assert.equal(result.decisions.completionPercentage, 25);

  // Recent lists ordered descending
  assert.equal(result.decisions.recentlyCreated[0].decisionId, 3);
  assert.equal(result.decisions.recentlyFinalized.length, 1);
  assert.equal(result.decisions.recentlyFinalized[0].decisionId, 1);

  // Voting aggregation: total active across 4 decisions = 5 + 1 + 0 + 5 = 11 out of 20 slots (55%)
  assert.equal(result.voting.totalActiveVotesCast, 11);
  assert.equal(result.voting.totalLegacyVotes, 1);
  assert.equal(result.voting.totalCombinedVotes, 12);
  assert.equal(result.voting.overallParticipationPercentage, 55);

  // Zero votes & low participation
  assert.deepEqual(
    result.voting.decisionsWithNoVotes.map((d) => d.decisionId),
    [3]
  );
  assert.deepEqual(
    result.voting.decisionsWithLowParticipation.map((d) => d.decisionId),
    [3, 2]
  );

  // Action items propagated cleanly
  assert.equal(result.overview.actionItems.overdue, 1);
  assert.equal(result.overview.actionItems.completionPercentage, 50);

  // Secret Ballot privacy verification: only aggregate counts, no user_id or individual ballot rows
  const votingSerialized = JSON.stringify({
    decisions: result.decisions,
    voting: result.voting,
  });
  assert.ok(!votingSerialized.includes('decision_votes'));
  assert.ok(!votingSerialized.includes('user_id'));
  assert.ok(!votingSerialized.includes('option_id'));
  assert.match(result.voting.privacyNote, /Secret Ballot/i);
});

test('handles all tasks completed and overdue task summaries accurately', () => {
  const allCompleted = computeWorkspaceAnalytics({
    decisions: [],
    eligibleMemberCount: 3,
    actionItemsProgress: makeProgress({
      total: 5,
      completed: 5,
      remaining: 0,
      completionPercentage: 100,
    }),
  });
  assert.equal(allCompleted.overview.actionItems.completionPercentage, 100);
  assert.equal(allCompleted.overview.actionItems.overdue, 0);

  const withOverdue = computeWorkspaceAnalytics({
    decisions: [],
    eligibleMemberCount: 3,
    actionItemsProgress: makeProgress({
      total: 3,
      completed: 1,
      inProgress: 1,
      todo: 1,
      remaining: 2,
      overdue: 2,
      completionPercentage: 33,
    }),
  });
  assert.equal(withOverdue.overview.actionItems.overdue, 2);
  assert.equal(withOverdue.overview.actionItems.remaining, 2);
});

test('handles partially available data errors gracefully without fabricating metrics', () => {
  const partial = computeWorkspaceAnalytics({
    decisions: [
      makeDecision({
        id: 1,
        status: 'voting',
        options: [makeOption(1, 2)],
      }),
    ],
    eligibleMemberCount: null,
    actionItemsProgress: makeProgress(),
    recentActivities: [],
    dataStatus: {
      membersLoadError: 'Unable to load workspace member roster right now.',
      actionItemsLoadError: 'Unable to load workspace action item progress right now.',
      activitiesLoadError: 'Unable to load recent workspace activity right now.',
    },
  });

  assert.equal(partial.overview.totalMembers, null);
  assert.equal(partial.voting.eligibleParticipants, null);
  assert.equal(partial.voting.overallParticipationPercentage, null);
  assert.equal(
    partial.dataStatus.membersLoadError,
    'Unable to load workspace member roster right now.'
  );
  assert.equal(
    partial.dataStatus.actionItemsLoadError,
    'Unable to load workspace action item progress right now.'
  );
  assert.equal(
    partial.dataStatus.activitiesLoadError,
    'Unable to load recent workspace activity right now.'
  );
});
