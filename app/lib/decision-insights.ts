import type {
  DecisionFinalizationItem,
  DecisionOptionItem,
  DecisionOptionPointItem,
  DecisionStatus,
  EvidenceItem,
} from './types';

export interface OptionComparisonMetric {
  optionId: number;
  label: string;
  votes: number;
  legacyVotes: number;
  activeVotes: number;
  percentage: number;
  prosCount: number;
  consCount: number;
  netPoints: number;
  prosHighlights: string[];
  consHighlights: string[];
  evidenceCount: number;
  evidenceWithSourcesCount: number;
  relevantEvidenceTitles: string[];
  relevantEvidenceSummary: string;
  isLeading: boolean;
  isTiedLeader: boolean;
  isFinalizedSelection: boolean;
}

export interface ParticipationInsight {
  eligibleMembers: number | null;
  membersVoted: number;
  membersNotVoted: number | null;
  participationPercentage: number | null;
  legacyVotesCount: number;
  totalCombinedVotes: number;
  participationLabel: string;
}

export interface EvidenceStrengthSummary {
  totalEvidenceCount: number;
  evidenceWithSourcesCount: number;
  totalSourceUrlsCount: number;
  optionsWithMatchedEvidenceCount: number;
  optionsWithoutMatchedEvidenceCount: number;
  coverageLevel: 'none' | 'limited' | 'moderate' | 'strong';
  coverageLabel: string;
  note: string;
}

export type DecisionWarningSeverity = 'high' | 'medium' | 'info';

export type DecisionWarningId =
  | 'already_finalized'
  | 'no_votes'
  | 'tied_or_close_votes'
  | 'low_participation'
  | 'missing_evidence'
  | 'missing_pros_cons';

export interface DecisionWarningItem {
  id: DecisionWarningId;
  severity: DecisionWarningSeverity;
  title: string;
  description: string;
  conditionExplained: string;
}

export type RecommendationStatus =
  | 'no_options'
  | 'no_votes'
  | 'tie'
  | 'leading'
  | 'finalized';

export interface SmartRecommendationSummary {
  status: RecommendationStatus;
  badgeText: string;
  headline: string;
  disclaimer: string;
  leadingOptionId: number | null;
  leadingOptionLabel: string | null;
  whyItLeads: string[];
  advantages: string[];
  disadvantages: string[];
  missingInformation: string[];
}

export interface DecisionSmartInsights {
  isClosed: boolean;
  isFinalized: boolean;
  totalVotes: number;
  comparisons: OptionComparisonMetric[];
  evidenceStrength: EvidenceStrengthSummary;
  participation: ParticipationInsight;
  warnings: DecisionWarningItem[];
  recommendation: SmartRecommendationSummary;
}

export interface ComputeDecisionInsightsInput {
  options: DecisionOptionItem[];
  status: DecisionStatus;
  evidence: EvidenceItem[];
  optionPoints: DecisionOptionPointItem[];
  eligibleMemberCount: number | null;
  activeFinalization?: DecisionFinalizationItem | null;
}

const ANALYTICAL_DISCLAIMER =
  'Analytical suggestion only — derived from recorded votes, pros/cons counts, decision-level evidence references, and workspace participation. It is not an objective truth or binding conclusion.';

const LOW_PARTICIPATION_THRESHOLD_PCT = 50;
const CLOSE_MARGIN_RATIO_THRESHOLD = 0.1;

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function doesTextMentionOptionLabel(haystack: string, optionLabel: string): boolean {
  const normalizedLabel = normalizeText(optionLabel);
  if (normalizedLabel.length < 2 || !haystack) {
    return false;
  }

  const normalizedHaystack = normalizeText(haystack);
  const pattern = new RegExp(
    `(?:^|[^a-z0-9])${escapeRegExp(normalizedLabel)}(?:$|[^a-z0-9])`,
    'i'
  );
  return pattern.test(normalizedHaystack);
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatOptionList(labels: string[]): string {
  if (labels.length === 0) return '';
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`;
}

export function computeDecisionSmartInsights(
  input: ComputeDecisionInsightsInput
): DecisionSmartInsights {
  const {
    options,
    status,
    evidence,
    optionPoints,
    eligibleMemberCount,
    activeFinalization = null,
  } = input;

  const isClosed = status === 'closed';
  const isFinalized = Boolean(activeFinalization);

  const normalizedOptions = options.map((opt) => {
    const totalOptionVotes = Math.max(0, Math.trunc(opt.votes));
    const legacyVotes = Math.max(
      0,
      Math.min(
        totalOptionVotes,
        typeof opt.legacy_votes === 'number' ? Math.trunc(opt.legacy_votes) : 0
      )
    );
    const activeVotes = Math.max(0, totalOptionVotes - legacyVotes);

    return {
      ...opt,
      votes: totalOptionVotes,
      legacyVotes,
      activeVotes,
    };
  });

  const totalVotes = normalizedOptions.reduce((sum, opt) => sum + opt.votes, 0);
  const totalActiveVotes = normalizedOptions.reduce(
    (sum, opt) => sum + opt.activeVotes,
    0
  );
  const totalLegacyVotes = normalizedOptions.reduce(
    (sum, opt) => sum + opt.legacyVotes,
    0
  );

  const topVoteCount =
    normalizedOptions.length > 0
      ? Math.max(...normalizedOptions.map((opt) => opt.votes))
      : 0;
  const leadingOptions =
    topVoteCount > 0
      ? normalizedOptions.filter((opt) => opt.votes === topVoteCount)
      : [];
  const isTie = leadingOptions.length > 1;

  const sortedByVotesDesc = [...normalizedOptions].sort((a, b) => {
    if (b.votes !== a.votes) return b.votes - a.votes;
    return a.id - b.id;
  });
  const runnerUpOption =
    leadingOptions.length === 1
      ? sortedByVotesDesc.find((opt) => opt.id !== leadingOptions[0].id) ?? null
      : null;
  const voteMargin =
    leadingOptions.length === 1 && runnerUpOption
      ? leadingOptions[0].votes - runnerUpOption.votes
      : 0;

  const pointsByOption = new Map<
    number,
    { pros: DecisionOptionPointItem[]; cons: DecisionOptionPointItem[] }
  >();
  for (const point of optionPoints) {
    const existing = pointsByOption.get(point.decision_option_id) ?? {
      pros: [],
      cons: [],
    };
    if (point.type === 'pro') {
      existing.pros.push(point);
    } else {
      existing.cons.push(point);
    }
    pointsByOption.set(point.decision_option_id, existing);
  }

  const evidenceRecords = evidence.map((item) => ({
    item,
    searchableText: `${item.title} ${item.description ?? ''}`,
    sourceUrlCount: Array.isArray(item.source_urls) ? item.source_urls.length : 0,
  }));

  const rawComparisons: OptionComparisonMetric[] = normalizedOptions.map((opt) => {
    const percentage =
      totalVotes > 0 ? roundOneDecimal((opt.votes / totalVotes) * 100) : 0;

    const optionPointsGroup = pointsByOption.get(opt.id) ?? { pros: [], cons: [] };
    const prosCount = optionPointsGroup.pros.length;
    const consCount = optionPointsGroup.cons.length;
    const netPoints = prosCount - consCount;

    const matchedEvidence = evidenceRecords.filter((rec) =>
      doesTextMentionOptionLabel(rec.searchableText, opt.label)
    );
    const evidenceCount = matchedEvidence.length;
    const evidenceWithSourcesCount = matchedEvidence.filter(
      (rec) => rec.sourceUrlCount > 0
    ).length;
    const relevantEvidenceTitles = matchedEvidence
      .slice(0, 3)
      .map((rec) => rec.item.title);

    let relevantEvidenceSummary: string;
    if (evidenceCount > 0) {
      const moreCount = evidenceCount - relevantEvidenceTitles.length;
      const titleList = relevantEvidenceTitles.join('; ');
      relevantEvidenceSummary =
        moreCount > 0
          ? `${titleList} (+${moreCount} more)`
          : titleList;
    } else if (evidence.length > 0) {
      relevantEvidenceSummary =
        'No decision evidence explicitly mentions this option label.';
    } else {
      relevantEvidenceSummary = 'No evidence recorded for this decision.';
    }

    const isLeading = topVoteCount > 0 && opt.votes === topVoteCount;
    const isTiedLeader = isLeading && isTie;
    const isFinalizedSelection = activeFinalization?.selected_option_id === opt.id;

    return {
      optionId: opt.id,
      label: opt.label,
      votes: opt.votes,
      legacyVotes: opt.legacyVotes,
      activeVotes: opt.activeVotes,
      percentage,
      prosCount,
      consCount,
      netPoints,
      prosHighlights: optionPointsGroup.pros.slice(0, 3).map((p) => p.content),
      consHighlights: optionPointsGroup.cons.slice(0, 3).map((c) => c.content),
      evidenceCount,
      evidenceWithSourcesCount,
      relevantEvidenceTitles,
      relevantEvidenceSummary,
      isLeading,
      isTiedLeader,
      isFinalizedSelection,
    };
  });

  const comparisons = [...rawComparisons].sort((a, b) => {
    if (a.isFinalizedSelection !== b.isFinalizedSelection) {
      return a.isFinalizedSelection ? -1 : 1;
    }
    if (b.votes !== a.votes) return b.votes - a.votes;
    if (b.netPoints !== a.netPoints) return b.netPoints - a.netPoints;
    if (b.evidenceCount !== a.evidenceCount) return b.evidenceCount - a.evidenceCount;
    return a.optionId - b.optionId;
  });

  // Evidence Strength (honest coverage metrics only — no invented quality scores)
  const totalEvidenceCount = evidence.length;
  const totalSourceUrlsCount = evidenceRecords.reduce(
    (sum, rec) => sum + rec.sourceUrlCount,
    0
  );
  const totalEvidenceWithSourcesCount = evidenceRecords.filter(
    (rec) => rec.sourceUrlCount > 0
  ).length;
  const optionsWithMatchedEvidenceCount = comparisons.filter(
    (opt) => opt.evidenceCount > 0
  ).length;
  const optionsWithoutMatchedEvidenceCount =
    comparisons.length - optionsWithMatchedEvidenceCount;

  let coverageLevel: EvidenceStrengthSummary['coverageLevel'];
  let coverageLabel: string;
  if (totalEvidenceCount === 0) {
    coverageLevel = 'none';
    coverageLabel = 'No supporting evidence';
  } else if (totalEvidenceCount === 1 || totalEvidenceWithSourcesCount === 0) {
    coverageLevel = 'limited';
    coverageLabel = 'Limited evidence coverage';
  } else if (
    comparisons.length === 0 ||
    optionsWithMatchedEvidenceCount === comparisons.length
  ) {
    coverageLevel = 'strong';
    coverageLabel = 'Broad evidence coverage';
  } else {
    coverageLevel = 'moderate';
    coverageLabel = 'Partial evidence coverage';
  }

  const evidenceStrength: EvidenceStrengthSummary = {
    totalEvidenceCount,
    evidenceWithSourcesCount: totalEvidenceWithSourcesCount,
    totalSourceUrlsCount,
    optionsWithMatchedEvidenceCount,
    optionsWithoutMatchedEvidenceCount,
    coverageLevel,
    coverageLabel,
    note:
      totalEvidenceCount === 0
        ? 'No decision-level evidence items have been attached yet.'
        : `Coverage reflects ${totalEvidenceCount} decision-level evidence item${totalEvidenceCount === 1 ? '' : 's'} (${totalEvidenceWithSourcesCount} citing ${totalSourceUrlsCount} source URL${totalSourceUrlsCount === 1 ? '' : 's'}). Option counts reflect explicit option-name mentions and are not verification scores.`,
  };

  // Participation Insights (computed cleanly from workspace_members and active decision_votes counts)
  const normalizedEligibleMembers =
    typeof eligibleMemberCount === 'number' && eligibleMemberCount >= 0
      ? Math.trunc(eligibleMemberCount)
      : null;
  const membersNotVoted =
    normalizedEligibleMembers !== null
      ? Math.max(
          0,
          normalizedEligibleMembers -
            Math.min(normalizedEligibleMembers, totalActiveVotes)
        )
      : null;
  const participationPercentage =
    normalizedEligibleMembers !== null
      ? normalizedEligibleMembers > 0
        ? Math.min(100, roundOneDecimal((totalActiveVotes / normalizedEligibleMembers) * 100))
        : 0
      : null;

  let participationLabel: string;
  if (normalizedEligibleMembers === null) {
    participationLabel = `${totalActiveVotes} active member vote${totalActiveVotes === 1 ? '' : 's'} recorded (workspace member count unavailable).`;
  } else if (normalizedEligibleMembers === 0) {
    participationLabel = 'No eligible workspace members found.';
  } else {
    participationLabel = `${totalActiveVotes} of ${normalizedEligibleMembers} eligible workspace member${normalizedEligibleMembers === 1 ? '' : 's'} voted (${participationPercentage}%).`;
  }

  const participation: ParticipationInsight = {
    eligibleMembers: normalizedEligibleMembers,
    membersVoted: totalActiveVotes,
    membersNotVoted,
    participationPercentage,
    legacyVotesCount: totalLegacyVotes,
    totalCombinedVotes: totalVotes,
    participationLabel,
  };

  // Decision Warnings
  const warnings: DecisionWarningItem[] = [];

  if (isFinalized && activeFinalization) {
    warnings.push({
      id: 'already_finalized',
      severity: 'info',
      title: 'Decision is already finalized',
      description: `${activeFinalization.selected_option_label ?? 'An option'} has been recorded as the finalized outcome. Voting and edits are locked unless an admin reopens the decision.`,
      conditionExplained:
        'Shown whenever an active record exists in decision_finalizations for this decision.',
    });
  }

  if (comparisons.length > 0 && totalVotes === 0) {
    warnings.push({
      id: 'no_votes',
      severity: 'high',
      title: 'No votes submitted yet',
      description:
        normalizedEligibleMembers && normalizedEligibleMembers > 0
          ? `0 of ${normalizedEligibleMembers} eligible workspace members have voted so far.`
          : 'No votes have been cast on any option yet.',
      conditionExplained:
        'Triggered when the decision has options but total combined votes equal 0.',
    });
  } else if (isTie && leadingOptions.length > 1) {
    const tiedLabels = leadingOptions.map((o) => o.label);
    warnings.push({
      id: 'tied_or_close_votes',
      severity: 'medium',
      title: 'Multiple options are tied at the top',
      description: `${formatOptionList(tiedLabels)} share the highest count with ${topVoteCount} vote${topVoteCount === 1 ? '' : 's'} each.`,
      conditionExplained:
        'Triggered when 2 or more options share the highest vote count (> 0).',
    });
  } else if (
    leadingOptions.length === 1 &&
    runnerUpOption &&
    totalVotes > 0 &&
    (voteMargin === 1 || voteMargin / totalVotes <= CLOSE_MARGIN_RATIO_THRESHOLD)
  ) {
    const marginPct = roundOneDecimal((voteMargin / totalVotes) * 100);
    warnings.push({
      id: 'tied_or_close_votes',
      severity: 'medium',
      title: 'Very close voting margin',
      description: `${leadingOptions[0].label} leads ${runnerUpOption.label} by only ${voteMargin} vote${voteMargin === 1 ? '' : 's'} (${marginPct}% of total votes).`,
      conditionExplained:
        'Triggered when the lead over the runner-up is 1 vote or at most 10% of total votes.',
    });
  }

  if (
    normalizedEligibleMembers !== null &&
    normalizedEligibleMembers > 1 &&
    participationPercentage !== null &&
    participationPercentage < LOW_PARTICIPATION_THRESHOLD_PCT &&
    (totalActiveVotes > 0 || totalLegacyVotes > 0)
  ) {
    warnings.push({
      id: 'low_participation',
      severity: 'medium',
      title: 'Low member participation',
      description: `Only ${totalActiveVotes} of ${normalizedEligibleMembers} eligible members (${participationPercentage}%) have cast an active vote.`,
      conditionExplained: `Triggered when active voter participation is below ${LOW_PARTICIPATION_THRESHOLD_PCT}% of eligible workspace members (with at least 2 members and existing vote activity).`,
    });
  }

  const optionsMissingEvidence = comparisons.filter((opt) => opt.evidenceCount === 0);
  if (comparisons.length > 0) {
    if (totalEvidenceCount === 0) {
      warnings.push({
        id: 'missing_evidence',
        severity: 'high',
        title: 'No supporting evidence attached',
        description:
          'This decision currently has zero evidence items. Adding referenced sources helps validate assumptions before finalizing.',
        conditionExplained:
          'Triggered when the decision has 0 attached evidence records.',
      });
    } else if (optionsMissingEvidence.length > 0) {
      const missingLabels = optionsMissingEvidence.map((o) => o.label);
      warnings.push({
        id: 'missing_evidence',
        severity: 'medium',
        title: 'Options lack explicit evidence references',
        description: `${formatOptionList(missingLabels)} ${optionsMissingEvidence.length === 1 ? 'is' : 'are'} not explicitly mentioned in any attached decision evidence.`,
        conditionExplained:
          'Triggered when one or more options have 0 matching mentions across decision evidence titles/descriptions.',
      });
    } else if (totalEvidenceWithSourcesCount === 0) {
      warnings.push({
        id: 'missing_evidence',
        severity: 'info',
        title: 'Evidence has no source URLs',
        description:
          'Evidence records exist, but none currently include external reference URLs.',
        conditionExplained:
          'Triggered when all attached evidence records have 0 entries in source_urls.',
      });
    }
  }

  const optionsMissingPros = comparisons.filter((opt) => opt.prosCount === 0);
  const optionsMissingCons = comparisons.filter((opt) => opt.consCount === 0);
  if (
    comparisons.length > 0 &&
    (optionsMissingPros.length > 0 || optionsMissingCons.length > 0)
  ) {
    const gapParts: string[] = [];
    if (optionsMissingPros.length > 0) {
      gapParts.push(
        `missing pros on ${formatOptionList(optionsMissingPros.map((o) => o.label))}`
      );
    }
    if (optionsMissingCons.length > 0) {
      gapParts.push(
        `missing cons on ${formatOptionList(optionsMissingCons.map((o) => o.label))}`
      );
    }
    warnings.push({
      id: 'missing_pros_cons',
      severity: 'medium',
      title: 'Incomplete Pros & Cons coverage',
      description: `Balanced comparison is incomplete: ${gapParts.join('; ')}.`,
      conditionExplained:
        'Triggered when any option has 0 recorded pros or 0 recorded cons.',
    });
  }

  // Missing info summary used inside Smart Recommendation
  const missingInformation: string[] = [];
  if (comparisons.length === 0) {
    missingInformation.push('Add at least two decision options to compare alternatives.');
  } else {
    if (totalVotes === 0) {
      missingInformation.push('No votes have been cast by workspace members yet.');
    } else if (membersNotVoted !== null && membersNotVoted > 0) {
      missingInformation.push(
        `${membersNotVoted} eligible workspace member${membersNotVoted === 1 ? ' has' : 's have'} not voted yet.`
      );
    }
    if (totalEvidenceCount === 0) {
      missingInformation.push('No decision evidence records or source links have been added.');
    } else if (optionsMissingEvidence.length > 0) {
      missingInformation.push(
        `No explicit evidence reference mentions ${formatOptionList(optionsMissingEvidence.map((o) => o.label))}.`
      );
    }
    if (optionsMissingPros.length > 0 || optionsMissingCons.length > 0) {
      missingInformation.push(
        `${optionsMissingPros.length > 0 ? 'Pros' : ''}${optionsMissingPros.length > 0 && optionsMissingCons.length > 0 ? ' and ' : ''}${optionsMissingCons.length > 0 ? 'Cons' : ''} are incomplete for at least one option.`
      );
    }
    if (isTie && !isFinalized) {
      missingInformation.push(
        'Additional votes or trade-off discussion are needed to resolve the current tie.'
      );
    }
  }

  // Transparent rule-based Recommendation Summary
  let recommendation: SmartRecommendationSummary;

  if (comparisons.length === 0) {
    recommendation = {
      status: 'no_options',
      badgeText: 'Analytical Suggestion',
      headline: 'Add decision options to generate insights',
      disclaimer: ANALYTICAL_DISCLAIMER,
      leadingOptionId: null,
      leadingOptionLabel: null,
      whyItLeads: [
        'No options exist on this decision yet, so comparative analysis cannot run.',
      ],
      advantages: [],
      disadvantages: [],
      missingInformation,
    };
  } else if (isFinalized && activeFinalization) {
    const finalizedMetric =
      comparisons.find(
        (c) => c.optionId === activeFinalization.selected_option_id
      ) ?? null;
    const finalizedLabel =
      finalizedMetric?.label ??
      activeFinalization.selected_option_label ??
      'Selected Option';

    const whyItLeads: string[] = [
      `Formally finalized by ${activeFinalization.finalizedByName} with status closed.`,
    ];
    if (finalizedMetric) {
      whyItLeads.push(
        `Finished with ${finalizedMetric.votes} vote${finalizedMetric.votes === 1 ? '' : 's'} (${finalizedMetric.percentage}% of ${totalVotes} total vote${totalVotes === 1 ? '' : 's'}).`
      );
      whyItLeads.push(
        `Recorded ${finalizedMetric.prosCount} pro${finalizedMetric.prosCount === 1 ? '' : 's'}, ${finalizedMetric.consCount} con${finalizedMetric.consCount === 1 ? '' : 's'}, and ${finalizedMetric.evidenceCount} option-matched evidence reference${finalizedMetric.evidenceCount === 1 ? '' : 's'}.`
      );
    }

    recommendation = {
      status: 'finalized',
      badgeText: 'Analytical Summary · Finalized',
      headline: `Finalized outcome: ${finalizedLabel}`,
      disclaimer: ANALYTICAL_DISCLAIMER,
      leadingOptionId: finalizedMetric?.optionId ?? null,
      leadingOptionLabel: finalizedLabel,
      whyItLeads,
      advantages:
        finalizedMetric && finalizedMetric.prosHighlights.length > 0
          ? finalizedMetric.prosHighlights
          : finalizedMetric
            ? ['No pros recorded for the finalized option.']
            : [],
      disadvantages:
        finalizedMetric && finalizedMetric.consHighlights.length > 0
          ? finalizedMetric.consHighlights
          : finalizedMetric
            ? ['No cons recorded for the finalized option.']
            : [],
      missingInformation,
    };
  } else if (totalVotes === 0) {
    const bestQualMetric = [...comparisons].sort((a, b) => {
      if (b.netPoints !== a.netPoints) return b.netPoints - a.netPoints;
      if (b.evidenceCount !== a.evidenceCount) return b.evidenceCount - a.evidenceCount;
      return a.optionId - b.optionId;
    })[0];

    const hasQualitativeSignal =
      bestQualMetric &&
      (bestQualMetric.prosCount > 0 ||
        bestQualMetric.consCount > 0 ||
        bestQualMetric.evidenceCount > 0);

    const whyItLeads: string[] = [
      'Zero votes have been submitted so far, so no option leads in polling.',
    ];
    if (hasQualitativeSignal && bestQualMetric) {
      whyItLeads.push(
        `Based solely on non-vote signals, ${bestQualMetric.label} currently shows the strongest balance (${bestQualMetric.prosCount} pros, ${bestQualMetric.consCount} cons, ${bestQualMetric.evidenceCount} evidence reference${bestQualMetric.evidenceCount === 1 ? '' : 's'}).`
      );
    }

    recommendation = {
      status: 'no_votes',
      badgeText: 'Analytical Suggestion · Awaiting Votes',
      headline: 'No clear leader yet — voting has not started',
      disclaimer: ANALYTICAL_DISCLAIMER,
      leadingOptionId: null,
      leadingOptionLabel: null,
      whyItLeads,
      advantages: hasQualitativeSignal ? bestQualMetric.prosHighlights : [],
      disadvantages: hasQualitativeSignal ? bestQualMetric.consHighlights : [],
      missingInformation,
    };
  } else if (isTie) {
    const tiedMetrics = comparisons.filter((c) => c.isTiedLeader);
    const tiedLabels = tiedMetrics.map((m) => m.label);

    const whyItLeads: string[] = [
      `${formatOptionList(tiedLabels)} are tied for first place with ${topVoteCount} vote${topVoteCount === 1 ? '' : 's'} each (${tiedMetrics[0]?.percentage ?? 0}% share each).`,
      ...tiedMetrics.map(
        (m) =>
          `${m.label}: ${m.prosCount} pro${m.prosCount === 1 ? '' : 's'}, ${m.consCount} con${m.consCount === 1 ? '' : 's'}, ${m.evidenceCount} evidence reference${m.evidenceCount === 1 ? '' : 's'}.`
      ),
    ];

    const qualitativeLeader = [...tiedMetrics].sort((a, b) => {
      if (b.netPoints !== a.netPoints) return b.netPoints - a.netPoints;
      if (b.evidenceCount !== a.evidenceCount) return b.evidenceCount - a.evidenceCount;
      return a.optionId - b.optionId;
    })[0];

    recommendation = {
      status: 'tie',
      badgeText: 'Analytical Suggestion · Tied',
      headline: `No single leader — ${formatOptionList(tiedLabels)} are tied`,
      disclaimer: ANALYTICAL_DISCLAIMER,
      leadingOptionId: null,
      leadingOptionLabel: null,
      whyItLeads,
      advantages:
        qualitativeLeader && qualitativeLeader.prosHighlights.length > 0
          ? qualitativeLeader.prosHighlights.map(
              (text) => `${qualitativeLeader.label}: ${text}`
            )
          : [],
      disadvantages:
        qualitativeLeader && qualitativeLeader.consHighlights.length > 0
          ? qualitativeLeader.consHighlights.map(
              (text) => `${qualitativeLeader.label}: ${text}`
            )
          : [],
      missingInformation,
    };
  } else {
    const leaderMetric =
      comparisons.find((c) => c.isLeading) ?? comparisons[0];
    const runnerUpMetric =
      comparisons.find((c) => c.optionId !== leaderMetric.optionId) ?? null;

    const whyItLeads: string[] = [
      `${leaderMetric.label} holds ${leaderMetric.votes} of ${totalVotes} total vote${totalVotes === 1 ? '' : 's'} (${leaderMetric.percentage}%).`,
    ];
    if (runnerUpMetric) {
      whyItLeads.push(
        `Leads runner-up ${runnerUpMetric.label} by ${leaderMetric.votes - runnerUpMetric.votes} vote${leaderMetric.votes - runnerUpMetric.votes === 1 ? '' : 's'}.`
      );
    }
    whyItLeads.push(
      `Trade-off & evidence profile: ${leaderMetric.prosCount} pro${leaderMetric.prosCount === 1 ? '' : 's'}, ${leaderMetric.consCount} con${leaderMetric.consCount === 1 ? '' : 's'}, and ${leaderMetric.evidenceCount} explicit evidence reference${leaderMetric.evidenceCount === 1 ? '' : 's'}.`
    );
    if (participation.participationPercentage !== null && participation.eligibleMembers !== null) {
      whyItLeads.push(
        `Current member participation is ${participation.participationPercentage}% (${participation.membersVoted}/${participation.eligibleMembers}).`
      );
    }

    recommendation = {
      status: 'leading',
      badgeText: 'Analytical Suggestion',
      headline: isClosed
        ? `Closed without finalization — ${leaderMetric.label} finished ahead`
        : `${leaderMetric.label} currently leads on recorded signals`,
      disclaimer: ANALYTICAL_DISCLAIMER,
      leadingOptionId: leaderMetric.optionId,
      leadingOptionLabel: leaderMetric.label,
      whyItLeads,
      advantages:
        leaderMetric.prosHighlights.length > 0
          ? leaderMetric.prosHighlights
          : ['No pros have been recorded for this option yet.'],
      disadvantages:
        leaderMetric.consHighlights.length > 0
          ? leaderMetric.consHighlights
          : ['No cons have been recorded for this option yet.'],
      missingInformation,
    };
  }

  return {
    isClosed,
    isFinalized,
    totalVotes,
    comparisons,
    evidenceStrength,
    participation,
    warnings,
    recommendation,
  };
}
