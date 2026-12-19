import type {
  ActionItemsProgressSummary,
  DecisionActivityItem,
  DecisionItem,
} from './types';

export interface WorkspaceDecisionParticipationItem {
  decisionId: number;
  title: string;
  status: DecisionItem['status'];
  isFinalized: boolean;
  optionsCount: number;
  totalCombinedVotes: number;
  activeVotersCount: number;
  legacyVotesCount: number;
  eligibleMembers: number | null;
  participationPercentage: number | null;
  createdAt: string;
  finalizedAt: string | null;
}

export interface WorkspaceOverviewStats {
  totalDecisions: number;
  activeDecisions: number;
  openDecisions: number;
  votingDecisions: number;
  finalizedDecisions: number;
  pendingDecisions: number;
  closedWithoutFinalization: number;
  totalMembers: number | null;
  actionItems: ActionItemsProgressSummary;
}

export interface WorkspaceDecisionAnalytics {
  totalCreated: number;
  activeCount: number;
  finalizedCount: number;
  pendingCount: number;
  closedUnfinalizedCount: number;
  completionPercentage: number;
  statusDistribution: {
    open: number;
    voting: number;
    finalized: number;
    closedUnfinalized: number;
  };
  recentlyCreated: WorkspaceDecisionParticipationItem[];
  recentlyFinalized: WorkspaceDecisionParticipationItem[];
  awaitingParticipation: WorkspaceDecisionParticipationItem[];
  lowParticipation: WorkspaceDecisionParticipationItem[];
}

export interface WorkspaceVotingAnalytics {
  eligibleParticipants: number | null;
  decisionsWithOptionsCount: number;
  totalActiveVotesCast: number;
  totalCombinedVotes: number;
  totalLegacyVotes: number;
  averageVotesPerDecision: number;
  overallParticipationPercentage: number | null;
  decisionsWithLowParticipation: WorkspaceDecisionParticipationItem[];
  decisionsWithNoVotes: WorkspaceDecisionParticipationItem[];
  privacyNote: string;
}

export interface WorkspaceAnalyticsDataStatus {
  decisionsLoadError: string | null;
  membersLoadError: string | null;
  actionItemsLoadError: string | null;
  finalizationsLoadError: string | null;
  activitiesLoadError: string | null;
}

export interface WorkspaceAnalyticsSummary {
  overview: WorkspaceOverviewStats;
  decisions: WorkspaceDecisionAnalytics;
  voting: WorkspaceVotingAnalytics;
  recentActivities: DecisionActivityItem[];
  dataStatus: WorkspaceAnalyticsDataStatus;
}

export interface ComputeWorkspaceAnalyticsInput {
  decisions: DecisionItem[];
  eligibleMemberCount: number | null;
  actionItemsProgress: ActionItemsProgressSummary;
  recentActivities?: DecisionActivityItem[];
  dataStatus?: Partial<WorkspaceAnalyticsDataStatus>;
}

const LOW_PARTICIPATION_THRESHOLD_PCT = 50;

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function summarizeDecisionParticipation(
  decision: DecisionItem,
  eligibleMembers: number | null
): WorkspaceDecisionParticipationItem {
  let totalCombinedVotes = 0;
  let totalLegacyVotes = 0;
  let activeVotersCount = 0;

  for (const opt of decision.options) {
    const votes = Number.isFinite(opt.votes) ? Math.max(0, Math.trunc(opt.votes)) : 0;
    const rawLegacy =
      typeof opt.legacy_votes === 'number' && Number.isFinite(opt.legacy_votes)
        ? Math.trunc(opt.legacy_votes)
        : 0;
    const legacy = Math.max(0, Math.min(votes, rawLegacy));
    const active = Math.max(0, votes - legacy);

    totalCombinedVotes += votes;
    totalLegacyVotes += legacy;
    activeVotersCount += active;
  }

  const optionsCount = decision.options.length;
  const participationPercentage =
    eligibleMembers !== null && eligibleMembers > 0 && optionsCount > 0
      ? Math.min(100, roundOneDecimal((activeVotersCount / eligibleMembers) * 100))
      : null;

  return {
    decisionId: decision.id,
    title: decision.title,
    status: decision.status,
    isFinalized: Boolean(decision.activeFinalization),
    optionsCount,
    totalCombinedVotes,
    activeVotersCount,
    legacyVotesCount: totalLegacyVotes,
    eligibleMembers,
    participationPercentage,
    createdAt: decision.created_at,
    finalizedAt: decision.activeFinalization?.finalized_at ?? null,
  };
}

/**
 * Computes workspace-wide overview KPIs, decision status analytics,
 * action item metrics, and Secret-Ballot-safe voting participation analytics.
 *
 * Definitions:
 * - activeDecisions: decisions not formally finalized and status !== 'closed' ('open' | 'voting').
 * - finalizedDecisions: decisions with an active record in decision_finalizations.
 * - pendingDecisions: all decisions without an active finalization (open + voting + closed without finalization).
 * - activeVotersCount per decision: SUM(opt.votes - opt.legacy_votes), maintained atomically by
 *   PostgreSQL decision_votes triggers (1 active vote per user per decision).
 */
export function computeWorkspaceAnalytics(
  input: ComputeWorkspaceAnalyticsInput
): WorkspaceAnalyticsSummary {
  const {
    decisions,
    eligibleMemberCount,
    actionItemsProgress,
    recentActivities = [],
    dataStatus = {},
  } = input;

  const normalizedEligibleMembers =
    typeof eligibleMemberCount === 'number' && eligibleMemberCount >= 0
      ? Math.trunc(eligibleMemberCount)
      : null;

  const normalizedStatus: WorkspaceAnalyticsDataStatus = {
    decisionsLoadError: dataStatus.decisionsLoadError ?? null,
    membersLoadError: dataStatus.membersLoadError ?? null,
    actionItemsLoadError: dataStatus.actionItemsLoadError ?? null,
    finalizationsLoadError: dataStatus.finalizationsLoadError ?? null,
    activitiesLoadError: dataStatus.activitiesLoadError ?? null,
  };

  let openDecisions = 0;
  let votingDecisions = 0;
  let finalizedDecisions = 0;
  let closedWithoutFinalization = 0;

  const perDecisionStats = decisions.map((d) => {
    if (d.activeFinalization) {
      finalizedDecisions += 1;
    } else if (d.status === 'closed') {
      closedWithoutFinalization += 1;
    } else if (d.status === 'voting') {
      votingDecisions += 1;
    } else {
      openDecisions += 1;
    }
    return summarizeDecisionParticipation(d, normalizedEligibleMembers);
  });

  const totalDecisions = decisions.length;
  const activeDecisions = openDecisions + votingDecisions;
  const pendingDecisions = totalDecisions - finalizedDecisions;
  const decisionCompletionPercentage =
    totalDecisions > 0 ? Math.round((finalizedDecisions / totalDecisions) * 100) : 0;

  const recentlyCreated = [...perDecisionStats]
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() ||
        b.decisionId - a.decisionId
    )
    .slice(0, 5);

  const recentlyFinalized = perDecisionStats
    .filter((d) => d.isFinalized && d.finalizedAt)
    .sort(
      (a, b) =>
        new Date(b.finalizedAt ?? 0).getTime() -
          new Date(a.finalizedAt ?? 0).getTime() || b.decisionId - a.decisionId
    )
    .slice(0, 5);

  const decisionsWithOptions = perDecisionStats.filter((d) => d.optionsCount > 0);
  const totalActiveVotesCast = decisionsWithOptions.reduce(
    (sum, d) => sum + d.activeVotersCount,
    0
  );
  const totalCombinedVotes = decisionsWithOptions.reduce(
    (sum, d) => sum + d.totalCombinedVotes,
    0
  );
  const totalLegacyVotes = decisionsWithOptions.reduce(
    (sum, d) => sum + d.legacyVotesCount,
    0
  );
  const averageVotesPerDecision =
    decisionsWithOptions.length > 0
      ? roundOneDecimal(totalActiveVotesCast / decisionsWithOptions.length)
      : 0;

  const overallParticipationPercentage =
    normalizedEligibleMembers !== null &&
    normalizedEligibleMembers > 0 &&
    decisionsWithOptions.length > 0
      ? Math.min(
          100,
          roundOneDecimal(
            (totalActiveVotesCast /
              (normalizedEligibleMembers * decisionsWithOptions.length)) *
              100
          )
        )
      : null;

  const decisionsWithNoVotes = decisionsWithOptions
    .filter((d) => d.totalCombinedVotes === 0)
    .sort((a, b) => {
      if (a.isFinalized !== b.isFinalized) return a.isFinalized ? 1 : -1;
      return b.decisionId - a.decisionId;
    });

  const awaitingParticipation = perDecisionStats
    .filter((d) => {
      if (d.isFinalized || d.status === 'closed' || d.optionsCount === 0) {
        return false;
      }
      if (normalizedEligibleMembers === null) {
        return d.totalCombinedVotes === 0;
      }
      return d.activeVotersCount < normalizedEligibleMembers;
    })
    .sort((a, b) => {
      const pctA = a.participationPercentage ?? 0;
      const pctB = b.participationPercentage ?? 0;
      if (pctA !== pctB) return pctA - pctB;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    })
    .slice(0, 6);

  const decisionsWithLowParticipation =
    normalizedEligibleMembers !== null && normalizedEligibleMembers > 1
      ? decisionsWithOptions
          .filter(
            (d) =>
              !d.isFinalized &&
              d.status !== 'closed' &&
              d.participationPercentage !== null &&
              d.participationPercentage < LOW_PARTICIPATION_THRESHOLD_PCT
          )
          .sort((a, b) => {
            const pctA = a.participationPercentage ?? 0;
            const pctB = b.participationPercentage ?? 0;
            if (pctA !== pctB) return pctA - pctB;
            return b.decisionId - a.decisionId;
          })
      : [];

  return {
    overview: {
      totalDecisions,
      activeDecisions,
      openDecisions,
      votingDecisions,
      finalizedDecisions,
      pendingDecisions,
      closedWithoutFinalization,
      totalMembers: normalizedEligibleMembers,
      actionItems: actionItemsProgress,
    },
    decisions: {
      totalCreated: totalDecisions,
      activeCount: activeDecisions,
      finalizedCount: finalizedDecisions,
      pendingCount: pendingDecisions,
      closedUnfinalizedCount: closedWithoutFinalization,
      completionPercentage: decisionCompletionPercentage,
      statusDistribution: {
        open: openDecisions,
        voting: votingDecisions,
        finalized: finalizedDecisions,
        closedUnfinalized: closedWithoutFinalization,
      },
      recentlyCreated,
      recentlyFinalized,
      awaitingParticipation,
      lowParticipation: decisionsWithLowParticipation.slice(0, 6),
    },
    voting: {
      eligibleParticipants: normalizedEligibleMembers,
      decisionsWithOptionsCount: decisionsWithOptions.length,
      totalActiveVotesCast,
      totalCombinedVotes,
      totalLegacyVotes,
      averageVotesPerDecision,
      overallParticipationPercentage,
      decisionsWithLowParticipation: decisionsWithLowParticipation.slice(0, 6),
      decisionsWithNoVotes: decisionsWithNoVotes.slice(0, 6),
      privacyNote:
        'Secret Ballot privacy enforced: counts aggregate total ballots per decision without querying or exposing individual voter records.',
    },
    recentActivities,
    dataStatus: normalizedStatus,
  };
}
