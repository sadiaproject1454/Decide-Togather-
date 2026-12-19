import { ACTIVITY_TYPE_META } from './decision-history';
import { computeDecisionSmartInsights } from './decision-insights';
import { computeDecisionResults } from './decision-results';
import type {
  DecisionActivityItem,
  DecisionFinalizationItem,
  DecisionItem,
  DecisionOptionPointItem,
  EvidenceItem,
} from './types';

export interface DecisionReportOptionDetail {
  optionId: number;
  label: string;
  description: string | null;
  votes: number;
  percentage: number;
  prosCount: number;
  consCount: number;
  prosDetails: string[];
  consDetails: string[];
  relatedEvidenceSummary: string;
  matchedEvidenceCount: number;
  isLeading: boolean;
  isTiedLeader: boolean;
  isFinalizedSelection: boolean;
}

export interface DecisionReportEvidenceEntry {
  id: number;
  title: string;
  description: string;
  associatedOptions: string[];
  sourceUrls: string[];
  creatorName: string;
  createdAtFormatted: string;
}

export interface DecisionReportHistoryEntry {
  id: number;
  timestampFormatted: string;
  categoryLabel: string;
  actorName: string;
  summary: string;
}

export interface DecisionReportData {
  brandName: string;
  reportTitle: string;
  decisionId: number;
  decisionTitle: string;
  workspaceName: string;
  decisionDescription: string;
  createdAtFormatted: string;
  generatedAtFormatted: string;
  generatedAtIso: string;

  overview: {
    statusLabel: string;
    creatorName: string;
    deadlineFormatted: string;
    optionsCount: number;
    optionLabels: string[];
    evidenceCount: number;
    prosCount: number;
    consCount: number;
    finalizationCount: number;
    activitiesCount: number;
  };

  optionsComparison: DecisionReportOptionDetail[];

  votingResults: {
    eligibleMembers: number | null;
    membersVoted: number;
    membersNotVoted: number | null;
    participationPercentage: number | null;
    totalCombinedVotes: number;
    legacyVotesCount: number;
    resultHeadline: string;
    votingResultSummary: string;
    participationSummary: string;
    privacyNotice: string;
  };

  evidenceSummary: {
    totalCount: number;
    totalSourceUrls: number;
    coverageLabel: string;
    coverageNote: string;
    items: DecisionReportEvidenceEntry[];
  };

  smartInsights: {
    badgeText: string;
    headline: string;
    disclaimer: string;
    leadingOptionLabel: string | null;
    whyItLeads: string[];
    advantages: string[];
    disadvantages: string[];
    missingInformation: string[];
    warnings: {
      severity: 'high' | 'medium' | 'info';
      title: string;
      description: string;
      conditionExplained: string;
    }[];
  };

  finalDecision: {
    isFinalized: boolean;
    statusLabel: string;
    winningOption: string | null;
    explanation: string | null;
    finalizedByName: string | null;
    finalizedAtFormatted: string | null;
    priorFinalizationsCount: number;
    summaryNote: string;
    loadError: string | null;
  };

  history: {
    totalCount: number;
    loadError: string | null;
    entries: DecisionReportHistoryEntry[];
  };
}

export interface BuildDecisionReportInput {
  decision: DecisionItem;
  workspaceName: string;
  creatorName: string;
  eligibleMemberCount: number | null;
  activeFinalization: DecisionFinalizationItem | null;
  finalizationHistory: DecisionFinalizationItem[];
  finalizationLoadError?: string | null;
  evidence: EvidenceItem[];
  optionPoints: DecisionOptionPointItem[];
  activities: DecisionActivityItem[];
  activitiesLoadError?: string | null;
  generatedAt?: Date;
}

export function formatReportDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown date';
  }
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatReportDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown timestamp';
  }
  return `${date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  })} UTC`;
}

export function generateReportPdfFilename(
  decisionTitle: string,
  decisionId: number
): string {
  const slug = decisionTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const safeSlug = slug || 'decision';
  return `decide-together-decision-${decisionId}-${safeSlug}.pdf`;
}

function normalizeLabel(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textMentionsOption(haystack: string, optionLabel: string): boolean {
  const cleanLabel = normalizeLabel(optionLabel);
  if (cleanLabel.length < 2 || !haystack) {
    return false;
  }
  const cleanHaystack = normalizeLabel(haystack);
  const pattern = new RegExp(
    `(?:^|[^a-z0-9])${escapeRegExp(cleanLabel)}(?:$|[^a-z0-9])`,
    'i'
  );
  return pattern.test(cleanHaystack);
}

export function buildDecisionReportData(
  input: BuildDecisionReportInput
): DecisionReportData {
  const {
    decision,
    workspaceName,
    creatorName,
    eligibleMemberCount,
    activeFinalization,
    finalizationHistory,
    finalizationLoadError = null,
    evidence,
    optionPoints,
    activities,
    activitiesLoadError = null,
    generatedAt = new Date(),
  } = input;

  const isFormallyFinalized = Boolean(activeFinalization);
  const pastFinalizations = finalizationHistory.filter((item) => !item.is_active);
  const isReopened =
    decision.status !== 'closed' &&
    !activeFinalization &&
    pastFinalizations.length > 0;

  let statusLabel: string;
  if (isFormallyFinalized) {
    statusLabel = 'Finalized (Closed)';
  } else if (decision.status === 'voting') {
    statusLabel = isReopened ? 'Voting Open (Reopened)' : 'Voting Open';
  } else if (decision.status === 'closed') {
    statusLabel = 'Closed (Not Formally Finalized)';
  } else {
    statusLabel = isReopened ? 'Open (Reopened)' : 'Open';
  }

  const results = computeDecisionResults(decision.options, decision.status);
  const insights = computeDecisionSmartInsights({
    options: decision.options,
    status: decision.status,
    evidence,
    optionPoints,
    eligibleMemberCount,
    activeFinalization,
  });

  const pointsByOptionId = new Map<
    number,
    { pros: string[]; cons: string[] }
  >();
  let totalPros = 0;
  let totalCons = 0;

  for (const point of optionPoints) {
    const bucket = pointsByOptionId.get(point.decision_option_id) ?? {
      pros: [],
      cons: [],
    };
    if (point.type === 'pro') {
      bucket.pros.push(point.content);
      totalPros += 1;
    } else {
      bucket.cons.push(point.content);
      totalCons += 1;
    }
    pointsByOptionId.set(point.decision_option_id, bucket);
  }

  const optionsComparison: DecisionReportOptionDetail[] =
    insights.comparisons.map((cmp) => {
      const bucket = pointsByOptionId.get(cmp.optionId) ?? {
        pros: [],
        cons: [],
      };
      return {
        optionId: cmp.optionId,
        label: cmp.label,
        description: null,
        votes: cmp.votes,
        percentage: cmp.percentage,
        prosCount: cmp.prosCount,
        consCount: cmp.consCount,
        prosDetails: bucket.pros,
        consDetails: bucket.cons,
        relatedEvidenceSummary: cmp.relevantEvidenceSummary,
        matchedEvidenceCount: cmp.evidenceCount,
        isLeading: cmp.isLeading,
        isTiedLeader: cmp.isTiedLeader,
        isFinalizedSelection: cmp.isFinalizedSelection,
      };
    });

  let votingResultSummary: string;
  if (results.totalVotes === 0) {
    votingResultSummary = 'No votes have been cast on any option yet.';
  } else if (results.resultState === 'tie') {
    const tiedNames = results.leadingOptions.map((o) => o.label).join(', ');
    votingResultSummary = `Voting is currently tied at ${results.topVoteCount} vote${results.topVoteCount === 1 ? '' : 's'} each between: ${tiedNames}.`;
  } else if (results.leadingOptions.length === 1) {
    const leader = results.leadingOptions[0];
    const marginText =
      results.runnerUpOption && results.voteDifference !== null
        ? ` leading runner-up "${results.runnerUpOption.label}" by ${results.voteDifference} vote${results.voteDifference === 1 ? '' : 's'}`
        : '';
    votingResultSummary = `"${leader.label}" has ${leader.votes} of ${results.totalVotes} vote${results.totalVotes === 1 ? '' : 's'} (${leader.percentage}%)${marginText}.`;
  } else {
    votingResultSummary = `${results.totalVotes} total vote${results.totalVotes === 1 ? '' : 's'} recorded.`;
  }

  const evidenceItems: DecisionReportEvidenceEntry[] = evidence.map((item) => {
    const haystack = `${item.title} ${item.description ?? ''}`;
    const associatedOptions = decision.options
      .filter((opt) => textMentionsOption(haystack, opt.label))
      .map((opt) => opt.label);

    return {
      id: item.id,
      title: item.title,
      description: item.description?.trim() || 'No description provided.',
      associatedOptions,
      sourceUrls: Array.isArray(item.source_urls) ? item.source_urls : [],
      creatorName: item.creatorName,
      createdAtFormatted: formatReportDate(item.created_at),
    };
  });

  const chronologicalActivities = [...activities].sort((a, b) => {
    const timeDiff =
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.id - b.id;
  });

  const historyEntries: DecisionReportHistoryEntry[] =
    chronologicalActivities.map((act) => ({
      id: act.id,
      timestampFormatted: formatReportDateTime(act.created_at),
      categoryLabel: ACTIVITY_TYPE_META[act.activity_type]?.label ?? 'Activity',
      actorName: act.actorName,
      summary: act.summary,
    }));

  const finalDecisionSummaryNote = activeFinalization
    ? `Decision formally finalized on ${formatReportDateTime(activeFinalization.finalized_at)} by ${activeFinalization.finalizedByName}.`
    : decision.status === 'closed'
      ? 'This decision is closed, but no formal finalization record has been saved.'
      : 'This decision is still open and has not been formally finalized yet.';

  const generatedIso = generatedAt.toISOString();

  return {
    brandName: 'Decide Together',
    reportTitle: 'Decision Executive Report',
    decisionId: decision.id,
    decisionTitle: decision.title,
    workspaceName,
    decisionDescription:
      decision.description?.trim() || 'No description provided.',
    createdAtFormatted: formatReportDate(decision.created_at),
    generatedAtFormatted: formatReportDateTime(generatedIso),
    generatedAtIso: generatedIso,

    overview: {
      statusLabel,
      creatorName,
      deadlineFormatted: decision.deadline
        ? formatReportDate(decision.deadline)
        : 'No deadline set',
      optionsCount: decision.options.length,
      optionLabels: decision.options.map((opt) => opt.label),
      evidenceCount: evidence.length,
      prosCount: totalPros,
      consCount: totalCons,
      finalizationCount: finalizationHistory.length,
      activitiesCount: activities.length,
    },

    optionsComparison,

    votingResults: {
      eligibleMembers: insights.participation.eligibleMembers,
      membersVoted: insights.participation.membersVoted,
      membersNotVoted: insights.participation.membersNotVoted,
      participationPercentage: insights.participation.participationPercentage,
      totalCombinedVotes: insights.participation.totalCombinedVotes,
      legacyVotesCount: insights.participation.legacyVotesCount,
      resultHeadline: results.statusHeadline,
      votingResultSummary,
      participationSummary: insights.participation.participationLabel,
      privacyNotice:
        'Secret-ballot privacy enforced: only aggregate vote totals and participation counts are included. Individual ballots and voter identities are never recorded or disclosed.',
    },

    evidenceSummary: {
      totalCount: insights.evidenceStrength.totalEvidenceCount,
      totalSourceUrls: insights.evidenceStrength.totalSourceUrlsCount,
      coverageLabel: insights.evidenceStrength.coverageLabel,
      coverageNote: insights.evidenceStrength.note,
      items: evidenceItems,
    },

    smartInsights: {
      badgeText: insights.recommendation.badgeText,
      headline: insights.recommendation.headline,
      disclaimer:
        'Analytical suggestion only — not guaranteed, objective, or binding. Synthesized automatically from recorded votes, pros/cons, decision-level evidence coverage, and member participation.',
      leadingOptionLabel: insights.recommendation.leadingOptionLabel,
      whyItLeads: insights.recommendation.whyItLeads,
      advantages: insights.recommendation.advantages,
      disadvantages: insights.recommendation.disadvantages,
      missingInformation: insights.recommendation.missingInformation,
      warnings: insights.warnings.map((w) => ({
        severity: w.severity,
        title: w.title,
        description: w.description,
        conditionExplained: w.conditionExplained,
      })),
    },

    finalDecision: {
      isFinalized: isFormallyFinalized,
      statusLabel: isFormallyFinalized
        ? 'Finalized'
        : decision.status === 'closed'
          ? 'Closed (Not Finalized)'
          : 'Open / Not Finalized',
      winningOption: activeFinalization?.selected_option_label ?? null,
      explanation: activeFinalization?.explanation ?? null,
      finalizedByName: activeFinalization?.finalizedByName ?? null,
      finalizedAtFormatted: activeFinalization
        ? formatReportDateTime(activeFinalization.finalized_at)
        : null,
      priorFinalizationsCount: pastFinalizations.length,
      summaryNote: finalDecisionSummaryNote,
      loadError: finalizationLoadError,
    },

    history: {
      totalCount: historyEntries.length,
      loadError: activitiesLoadError,
      entries: historyEntries,
    },
  };
}
