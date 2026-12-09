import type { DecisionOptionItem, DecisionStatus } from '@/app/lib/types';

export type DecisionResultState = 'no_votes' | 'leading' | 'tie';

export interface OptionResultMetric {
  optionId: number;
  label: string;
  votes: number;
  percentage: number;
  isLeader: boolean;
  isTiedLeader: boolean;
}

export interface DecisionResultsSummary {
  totalVotes: number;
  isClosed: boolean;
  resultState: DecisionResultState;
  statusHeadline: 'No votes yet' | 'Leading Option' | 'Tie';
  topVoteCount: number;
  leadingOptions: OptionResultMetric[];
  runnerUpOption: OptionResultMetric | null;
  voteDifference: number | null;
  options: OptionResultMetric[];
}

function sanitizeVoteCount(rawVotes: number): number {
  if (!Number.isFinite(rawVotes) || rawVotes <= 0) {
    return 0;
  }
  return Math.trunc(rawVotes);
}

/**
 * Computes aggregate voting distribution, leading/tie detection, and top-option
 * difference from decision_options without dividing by zero on empty votes.
 */
export function computeDecisionResults(
  rawOptions: DecisionOptionItem[],
  status: DecisionStatus
): DecisionResultsSummary {
  const isClosed = status === 'closed';
  const normalized = rawOptions.map((opt) => ({
    optionId: opt.id,
    label: opt.label,
    votes: sanitizeVoteCount(opt.votes),
  }));

  const totalVotes = normalized.reduce((sum, opt) => sum + opt.votes, 0);
  const topVoteCount =
    totalVotes > 0 ? normalized.reduce((max, opt) => Math.max(max, opt.votes), 0) : 0;
  const leaderCount =
    totalVotes > 0 ? normalized.filter((opt) => opt.votes === topVoteCount).length : 0;

  let resultState: DecisionResultState = 'no_votes';
  let statusHeadline: DecisionResultsSummary['statusHeadline'] = 'No votes yet';

  if (totalVotes > 0) {
    if (leaderCount === 1) {
      resultState = 'leading';
      statusHeadline = 'Leading Option';
    } else if (leaderCount > 1) {
      resultState = 'tie';
      statusHeadline = 'Tie';
    }
  }

  const options: OptionResultMetric[] = normalized.map((opt) => {
    const percentage = totalVotes > 0 ? Math.round((opt.votes / totalVotes) * 100) : 0;
    const isTop = totalVotes > 0 && opt.votes === topVoteCount;

    return {
      optionId: opt.optionId,
      label: opt.label,
      votes: opt.votes,
      percentage,
      isLeader: resultState === 'leading' && isTop,
      isTiedLeader: resultState === 'tie' && isTop,
    };
  });

  const sortedDesc = [...options].sort(
    (a, b) => b.votes - a.votes || a.optionId - b.optionId
  );
  const leadingOptions =
    totalVotes > 0 ? sortedDesc.filter((opt) => opt.votes === topVoteCount) : [];

  let runnerUpOption: OptionResultMetric | null = null;
  let voteDifference: number | null = null;

  if (totalVotes > 0 && sortedDesc.length >= 2) {
    runnerUpOption = sortedDesc[1];
    voteDifference = Math.max(0, sortedDesc[0].votes - sortedDesc[1].votes);
  }

  return {
    totalVotes,
    isClosed,
    resultState,
    statusHeadline,
    topVoteCount,
    leadingOptions,
    runnerUpOption,
    voteDifference,
    options,
  };
}
