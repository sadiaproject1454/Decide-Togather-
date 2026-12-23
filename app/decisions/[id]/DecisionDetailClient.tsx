'use client';

import { useActionState, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  closeDecisionAction,
  deleteDecisionAction,
  finalizeDecisionAction,
  reopenDecisionAction,
  updateDecisionAction,
  voteDecisionOptionAction,
} from '@/app/actions/decisions';
import { Badge, StatusBadge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import {
  ACTIVITY_TYPE_META,
  formatActivityTimestamp,
} from '@/app/lib/decision-history';
import { computeDecisionResults } from '@/app/lib/decision-results';
import type {
  ActionItem,
  ActionItemAssigneeOption,
  DecisionActivityItem,
  DecisionFinalizationItem,
  DecisionItem,
  DecisionOptionPointItem,
  DecisionStatus,
  EvidenceItem,
} from '@/app/lib/types';
import ActionItemsSection from './ActionItemsSection';
import EvidenceSection from './EvidenceSection';
import ExportReportControls from './ExportReportControls';
import OptionPointsSection from './OptionPointsSection';
import SmartInsightsSection from './SmartInsightsSection';

interface Props {
  decision: DecisionItem;
  currentUserId: string;
  workspaceName: string;
  creatorName: string;
  canManage: boolean;
  isWorkspaceAdmin: boolean;
  userVotedOptionId: number | null;
  userVoteLoadError: string | null;
  activeFinalization: DecisionFinalizationItem | null;
  finalizationHistory: DecisionFinalizationItem[];
  finalizationLoadError: string | null;
  evidence: EvidenceItem[];
  optionPoints: DecisionOptionPointItem[];
  actionItems: ActionItem[];
  actionItemsLoadError: string | null;
  workspaceAssignees: ActionItemAssigneeOption[];
  eligibleMemberCount: number | null;
  recentActivities: DecisionActivityItem[];
  activitiesLoadError: string | null;
}

interface EditableOption {
  id: number | null;
  label: string;
}

function formatDateInputValue(isoString: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function buildEditableOptions(options: DecisionItem['options']): EditableOption[] {
  if (options.length >= 2) {
    return options.map((o) => ({ id: o.id, label: o.label }));
  }
  return [
    ...options.map((o) => ({ id: o.id, label: o.label })),
    ...Array.from({ length: Math.max(0, 2 - options.length) }, () => ({
      id: null,
      label: '',
    })),
  ];
}

function DecisionEditOptionsFields({
  initialOptions,
  onOptionChange,
}: {
  initialOptions: DecisionItem['options'];
  onOptionChange: () => void;
}) {
  const [editOptions, setEditOptions] = useState<EditableOption[]>(() =>
    buildEditableOptions(initialOptions)
  );

  function addEditOption() {
    if (editOptions.length < 8) {
      setEditOptions([...editOptions, { id: null, label: '' }]);
      onOptionChange();
    }
  }

  function updateEditOption(index: number, label: string) {
    const next = [...editOptions];
    next[index] = { ...next[index], label };
    setEditOptions(next);
    onOptionChange();
  }

  function removeEditOption(index: number) {
    if (editOptions.length > 2) {
      setEditOptions(editOptions.filter((_, i) => i !== index));
      onOptionChange();
    }
  }

  return (
    <div className="pt-2 border-t border-gray-100">
      <div className="flex items-center justify-between mb-2">
        <label className="text-sm font-medium text-gray-700">
          Options ({editOptions.length}/8)
        </label>
        <span className="text-xs text-gray-400">Minimum 2 options</span>
      </div>

      <div className="space-y-2.5">
        {editOptions.map((opt, idx) => (
          <div key={opt.id ?? `new-${idx}`} className="flex items-center gap-2">
            <input type="hidden" name="optionIds" value={opt.id ?? ''} />
            <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center text-xs font-bold shrink-0">
              {idx + 1}
            </span>
            <input
              name="optionLabels"
              type="text"
              required={idx < 2}
              maxLength={120}
              value={opt.label}
              onChange={(e) => updateEditOption(idx, e.target.value)}
              placeholder={`Option ${idx + 1}`}
              className="flex-1 px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {editOptions.length > 2 && (
              <button
                type="button"
                onClick={() => removeEditOption(idx)}
                className="w-8 h-8 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors text-lg leading-none cursor-pointer"
                title="Remove option"
                aria-label={`Remove option ${idx + 1}`}
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>

      {editOptions.length < 8 && (
        <button
          type="button"
          onClick={addEditOption}
          className="mt-3 text-sm text-indigo-600 hover:text-indigo-700 font-medium cursor-pointer"
        >
          + Add option
        </button>
      )}
    </div>
  );
}

function formatDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function DecisionDetailClient({
  decision,
  currentUserId,
  workspaceName,
  creatorName,
  canManage,
  isWorkspaceAdmin,
  userVotedOptionId,
  userVoteLoadError,
  activeFinalization,
  finalizationHistory,
  finalizationLoadError,
  evidence,
  optionPoints,
  actionItems,
  actionItemsLoadError,
  workspaceAssignees,
  eligibleMemberCount,
  recentActivities,
  activitiesLoadError,
}: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<
    'view' | 'edit' | 'finalize' | 'reopen' | 'close' | 'delete'
  >('view');
  const [clientError, setClientError] = useState('');
  const [showEditFeedback, setShowEditFeedback] = useState(false);
  const [finalizeClientError, setFinalizeClientError] = useState('');
  const [reopenClientError, setReopenClientError] = useState('');

  const [editState, editAction, editPending] = useActionState(updateDecisionAction, undefined);
  const [finalizeState, finalizeAction, finalizePending] = useActionState(
    finalizeDecisionAction,
    undefined
  );
  const [reopenState, reopenAction, reopenPending] = useActionState(
    reopenDecisionAction,
    undefined
  );
  const [closeState, closeAction, closePending] = useActionState(closeDecisionAction, undefined);
  const [deleteState, deleteAction, deletePending] = useActionState(deleteDecisionAction, undefined);

  const [voteFeedback, setVoteFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [lastVoteResult, setLastVoteResult] = useState<{
    decisionId: number;
    optionId: number;
    serverBaseline: number | null;
  } | null>(null);
  const [votingOptionId, setVotingOptionId] = useState<number | null>(null);
  const [votePending, startVoteTransition] = useTransition();
  const voteInFlightRef = useRef(false);

  const selectedOptionId =
    lastVoteResult &&
    lastVoteResult.decisionId === decision.id &&
    lastVoteResult.serverBaseline === userVotedOptionId
      ? lastVoteResult.optionId
      : userVotedOptionId;

  const results = computeDecisionResults(decision.options, decision.status);
  const totalVotes = results.totalVotes;
  const canVote = !results.isClosed;
  const metricsByOptionId = new Map(results.options.map((m) => [m.optionId, m]));

  function handleVote(optionId: number) {
    if (!canVote || votePending || voteInFlightRef.current || optionId === selectedOptionId) {
      return;
    }

    voteInFlightRef.current = true;
    setVotingOptionId(optionId);
    setVoteFeedback(null);

    const formData = new FormData();
    formData.set('decisionId', String(decision.id));
    formData.set('optionId', String(optionId));

    startVoteTransition(async () => {
      try {
        const res = await voteDecisionOptionAction(undefined, formData);
        if (res?.error) {
          setVoteFeedback({ type: 'error', text: res.error });
          return;
        }
        if (typeof res?.optionId === 'number') {
          setLastVoteResult({
            decisionId: decision.id,
            optionId: res.optionId,
            serverBaseline: userVotedOptionId,
          });
        }
        setVoteFeedback({
          type: 'success',
          text: res?.success ?? 'Vote recorded successfully.',
        });
        router.refresh();
      } finally {
        voteInFlightRef.current = false;
        setVotingOptionId(null);
      }
    });
  }

  const optionsSignature = decision.options.map((o) => `${o.id}:${o.label}`).join('|');

  function openEditMode() {
    setClientError('');
    setShowEditFeedback(false);
    setMode('edit');
  }

  function handleEditSubmit(e: React.FormEvent<HTMLFormElement>) {
    const formData = new FormData(e.currentTarget);
    const title = String(formData.get('title') ?? '').trim();
    const description = String(formData.get('description') ?? '').trim();
    const cleanedOptions = formData
      .getAll('optionLabels')
      .map((label) => String(label).trim())
      .filter(Boolean);

    if (title.length < 3) {
      e.preventDefault();
      setClientError('Decision title must be at least 3 characters.');
      return;
    }
    if (title.length > 120) {
      e.preventDefault();
      setClientError('Decision title must be 120 characters or fewer.');
      return;
    }
    if (description.length > 2000) {
      e.preventDefault();
      setClientError('Description must be 2000 characters or fewer.');
      return;
    }
    if (cleanedOptions.length < 2) {
      e.preventDefault();
      setClientError('Please keep at least 2 non-empty options.');
      return;
    }
    if (cleanedOptions.some((o) => o.length > 120)) {
      e.preventDefault();
      setClientError('Each option must be 120 characters or fewer.');
      return;
    }
    const lowerSet = new Set(cleanedOptions.map((o) => o.toLowerCase()));
    if (lowerSet.size !== cleanedOptions.length) {
      e.preventDefault();
      setClientError('Option labels must be unique.');
      return;
    }

    setClientError('');
    setShowEditFeedback(true);
  }

  const editError = clientError || (showEditFeedback ? editState?.error : undefined);
  const pastFinalizations = finalizationHistory.filter((item) => !item.is_active);
  const isFormallyFinalized = decision.status === 'closed' && Boolean(activeFinalization);
  const isReopened =
    decision.status !== 'closed' && !activeFinalization && pastFinalizations.length > 0;
  const defaultFinalizeOptionId =
    results.leadingOptions[0]?.optionId ?? decision.options[0]?.id ?? 0;
  const canEditContent = canManage && !activeFinalization;
  const canFinalize =
    isWorkspaceAdmin && !activeFinalization && decision.options.length > 0;
  const canReopen = isWorkspaceAdmin && decision.status === 'closed';

  function handleFinalizeSubmit(e: React.FormEvent<HTMLFormElement>) {
    const formData = new FormData(e.currentTarget);
    const chosenId = Number(formData.get('selectedOptionId'));
    const explanation = String(formData.get('explanation') ?? '').trim();

    if (!Number.isSafeInteger(chosenId) || chosenId <= 0) {
      e.preventDefault();
      setFinalizeClientError('Please select the winning option.');
      return;
    }
    if (explanation.length < 5) {
      e.preventDefault();
      setFinalizeClientError('Final decision explanation must be at least 5 characters.');
      return;
    }
    if (explanation.length > 2000) {
      e.preventDefault();
      setFinalizeClientError('Final decision explanation must be 2000 characters or fewer.');
      return;
    }

    setFinalizeClientError('');
  }

  function handleReopenSubmit(e: React.FormEvent<HTMLFormElement>) {
    const formData = new FormData(e.currentTarget);
    const reason = String(formData.get('reason') ?? '').trim();

    if (reason.length < 5) {
      e.preventDefault();
      setReopenClientError('Please provide a reason for reopening (at least 5 characters).');
      return;
    }
    if (reason.length > 1000) {
      e.preventDefault();
      setReopenClientError('Reopen reason must be 1000 characters or fewer.');
      return;
    }

    setReopenClientError('');
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-4xl mx-auto">
      {/* Breadcrumb */}
      <nav className="flex flex-wrap items-center gap-2 text-sm text-gray-400 mb-6">
        <Link href="/dashboard" className="hover:text-gray-600">
          Dashboard
        </Link>
        <span>/</span>
        <Link href="/workspaces" className="hover:text-gray-600">
          Workspaces
        </Link>
        <span>/</span>
        <Link href={`/workspaces/${decision.workspace_id}`} className="hover:text-gray-600">
          {workspaceName}
        </Link>
        <span>/</span>
        <span className="text-gray-700 font-medium truncate max-w-[150px] sm:max-w-xs">
          {decision.title}
        </span>
      </nav>

      {/* Decision Header Card */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 sm:p-6 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 leading-snug break-words min-w-0">
            {decision.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isFormallyFinalized ? (
              <Badge label="Finalized" color="purple" />
            ) : (
              <>
                <StatusBadge status={decision.status} />
                {isReopened && <Badge label="Reopened" color="yellow" />}
              </>
            )}
            <Button
              href={`/decisions/${decision.id}/history`}
              variant="outline"
              size="sm"
            >
              📜 History &amp; Review
            </Button>
          </div>
        </div>

        <p className="text-sm text-gray-600 leading-relaxed mb-5 whitespace-pre-line">
          {decision.description || 'No description provided.'}
        </p>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-gray-400 pt-4 border-t border-gray-100">
          <span className="flex items-center gap-1">
            🏢{' '}
            <Link
              href={`/workspaces/${decision.workspace_id}`}
              className="hover:text-indigo-600 font-medium text-gray-600"
            >
              {workspaceName}
            </Link>
          </span>
          <span>👤 Created by {creatorName}</span>
          <span>
            📅 Created{' '}
            {new Date(decision.created_at).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </span>
          {decision.deadline && (
            <span>
              ⏰ Deadline{' '}
              {new Date(decision.deadline).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </span>
          )}
        </div>

        <ExportReportControls decisionId={decision.id} />
      </div>

      {/* Formal Final Decision Outcome Card (visible to all authorized workspace members) */}
      {activeFinalization && (
        <section
          aria-labelledby="final-decision-heading"
          className="bg-purple-50/70 border border-purple-200 rounded-xl p-5 sm:p-6 mb-6 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-lg" aria-hidden="true">
                🏁
              </span>
              <h2 id="final-decision-heading" className="text-base font-bold text-purple-950">
                Final Decision
              </h2>
            </div>
            <Badge label="Selected Outcome" color="purple" />
          </div>

          <div className="bg-white border border-purple-200 rounded-lg px-4 py-3">
            <p className="text-[11px] uppercase tracking-wide font-semibold text-purple-600 mb-0.5">
              Chosen Option
            </p>
            <p className="text-base font-bold text-gray-900 break-words">
              {activeFinalization.selected_option_label}
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold text-purple-900 mb-1">Final Explanation</p>
            <p className="text-sm text-gray-800 leading-relaxed whitespace-pre-line break-words">
              {activeFinalization.explanation}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-purple-800 pt-2 border-t border-purple-200/70">
            <span>👤 Finalized by {activeFinalization.finalizedByName}</span>
            <span>🕒 {formatDateTime(activeFinalization.finalized_at)}</span>
          </div>
        </section>
      )}

      {finalizationLoadError && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
        >
          {finalizationLoadError}
        </div>
      )}

      {/* Manage Buttons (Creator or Workspace Admin; Finalize/Close/Reopen restricted to Workspace Admin/Owner) */}
      {(canManage || canFinalize || canReopen || (isWorkspaceAdmin && canVote)) && (
        <div className="mb-6 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {canEditContent && (
              <Button
                variant={mode === 'edit' ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => {
                  if (mode === 'edit') {
                    setMode('view');
                    setClientError('');
                    setShowEditFeedback(false);
                  } else {
                    openEditMode();
                  }
                }}
              >
                ✏️ {mode === 'edit' ? 'Close Editor' : 'Edit Decision'}
              </Button>
            )}

            {canFinalize && (
              <Button
                variant={mode === 'finalize' ? 'secondary' : 'primary'}
                size="sm"
                onClick={() => {
                  setClientError('');
                  setFinalizeClientError('');
                  setShowEditFeedback(false);
                  setMode(mode === 'finalize' ? 'view' : 'finalize');
                }}
              >
                🏁 {mode === 'finalize' ? 'Cancel Finalize' : 'Finalize Decision'}
              </Button>
            )}

            {canReopen && (
              <Button
                variant={mode === 'reopen' ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => {
                  setClientError('');
                  setReopenClientError('');
                  setShowEditFeedback(false);
                  setMode(mode === 'reopen' ? 'view' : 'reopen');
                }}
              >
                🔓 {mode === 'reopen' ? 'Cancel Reopen' : 'Reopen Decision'}
              </Button>
            )}

            {isWorkspaceAdmin && canVote && (
              <Button
                variant={mode === 'close' ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => {
                  setClientError('');
                  setShowEditFeedback(false);
                  setMode(mode === 'close' ? 'view' : 'close');
                }}
              >
                🔒 {mode === 'close' ? 'Cancel Close' : 'Close Decision'}
              </Button>
            )}

            {canManage && (
              <Button
                variant={mode === 'delete' ? 'danger' : 'outline'}
                size="sm"
                onClick={() => {
                  setClientError('');
                  setShowEditFeedback(false);
                  setMode(mode === 'delete' ? 'view' : 'delete');
                }}
              >
                🗑️ {mode === 'delete' ? 'Cancel Delete' : 'Delete Decision'}
              </Button>
            )}
          </div>

          {finalizeState?.success && activeFinalization && (
            <div
              role="status"
              className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-xl"
            >
              ✅ {finalizeState.success}
            </div>
          )}

          {reopenState?.success && decision.status !== 'closed' && (
            <div
              role="status"
              className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-xl"
            >
              ✅ {reopenState.success}
            </div>
          )}

          {closeState?.success && decision.status === 'closed' && (
            <div
              role="status"
              className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-xl"
            >
              ✅ {closeState.success}
            </div>
          )}

          {showEditFeedback && editState?.success && mode === 'edit' && !clientError && (
            <div
              role="status"
              className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-xl"
            >
              ✅ {editState.success}
            </div>
          )}

          {/* Finalize Decision Panel (Admins/Owners only) */}
          {mode === 'finalize' && canFinalize && (
            <form
              key={`finalize-${decision.id}-${defaultFinalizeOptionId}`}
              action={finalizeAction}
              onSubmit={handleFinalizeSubmit}
              noValidate
              className="bg-purple-50 border border-purple-200 rounded-xl p-5 space-y-4"
            >
              <input type="hidden" name="decisionId" value={decision.id} />

              <div>
                <h2 className="text-base font-semibold text-purple-950">
                  Finalize &ldquo;{decision.title}&rdquo;
                </h2>
                <p className="text-xs text-purple-800 mt-1 leading-relaxed">
                  Select the winning option and explain the final decision for your team.
                  Finalizing closes voting while preserving all vote totals ({totalVotes} total
                  vote{totalVotes === 1 ? '' : 's'}).
                </p>
              </div>

              {(finalizeClientError || finalizeState?.error) && (
                <div
                  role="alert"
                  className="bg-white border border-red-300 text-red-700 text-xs px-3 py-2 rounded-lg"
                >
                  {finalizeClientError || finalizeState?.error}
                </div>
              )}

              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-purple-950 mb-1">
                  Select winning option <span className="text-red-500">*</span>
                </legend>
                <div className="space-y-2">
                  {decision.options.map((opt) => {
                    const metric = metricsByOptionId.get(opt.id);
                    const optVotes = metric?.votes ?? 0;
                    const optShare = metric?.percentage ?? 0;
                    return (
                      <label
                        key={opt.id}
                        className="flex items-center justify-between gap-3 bg-white border border-purple-200 rounded-lg px-3.5 py-2.5 cursor-pointer hover:border-purple-400"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="radio"
                            name="selectedOptionId"
                            value={opt.id}
                            defaultChecked={opt.id === defaultFinalizeOptionId}
                            onChange={() => {
                              if (finalizeClientError) setFinalizeClientError('');
                            }}
                            className="text-purple-600 focus:ring-purple-500"
                          />
                          <span className="text-sm font-medium text-gray-900 break-words">
                            {opt.label}
                          </span>
                          {metric?.isLeader && <Badge label="Leading" color="indigo" />}
                        </span>
                        <span className="text-xs text-gray-500 shrink-0">
                          {optVotes} vote{optVotes === 1 ? '' : 's'} ({optShare}%)
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div>
                <label
                  htmlFor="finalize-explanation"
                  className="block text-xs font-semibold text-purple-950 mb-1"
                >
                  Final decision summary / explanation <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="finalize-explanation"
                  name="explanation"
                  rows={3}
                  required
                  maxLength={2000}
                  onChange={() => {
                    if (finalizeClientError) setFinalizeClientError('');
                  }}
                  placeholder="Explain why this option was selected and any next steps..."
                  className="w-full px-3.5 py-2 border border-purple-200 bg-white rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                />
                <p className="text-[11px] text-purple-700 mt-1">
                  Minimum 5 characters, up to 2000 characters.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" size="sm" disabled={finalizePending}>
                  {finalizePending ? 'Finalizing decision…' : 'Confirm Final Decision'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={finalizePending}
                  onClick={() => {
                    setFinalizeClientError('');
                    setMode('view');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}

          {/* Reopen Decision Panel (Admins/Owners only, preserves prior finalization history) */}
          {mode === 'reopen' && canReopen && (
            <form
              key={`reopen-${decision.id}-${pastFinalizations.length}`}
              action={reopenAction}
              onSubmit={handleReopenSubmit}
              noValidate
              className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-4"
            >
              <input type="hidden" name="decisionId" value={decision.id} />

              <div>
                <h2 className="text-base font-semibold text-amber-950">
                  Reopen &ldquo;{decision.title}&rdquo;?
                </h2>
                <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                  {activeFinalization
                    ? 'Reopening resumes collaboration without overwriting the previous final decision. The current outcome, explanation, and timestamp will remain preserved in Finalization History.'
                    : 'Reopening resumes collaboration and voting on this closed decision.'}
                </p>
              </div>

              {(reopenClientError || reopenState?.error) && (
                <div
                  role="alert"
                  className="bg-white border border-red-300 text-red-700 text-xs px-3 py-2 rounded-lg"
                >
                  {reopenClientError || reopenState?.error}
                </div>
              )}

              <div>
                <label
                  htmlFor="reopen-next-status"
                  className="block text-xs font-semibold text-amber-950 mb-1"
                >
                  Reopen as status
                </label>
                <select
                  id="reopen-next-status"
                  name="nextStatus"
                  defaultValue="voting"
                  className="w-full sm:w-64 px-3 py-2 border border-amber-200 bg-white rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="voting">Voting (resume voting)</option>
                  <option value="open">Open (open for input)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="reopen-reason"
                  className="block text-xs font-semibold text-amber-950 mb-1"
                >
                  Reason for reopening <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="reopen-reason"
                  name="reason"
                  rows={2}
                  required
                  maxLength={1000}
                  onChange={() => {
                    if (reopenClientError) setReopenClientError('');
                  }}
                  placeholder="Explain why this decision is being reopened..."
                  className="w-full px-3.5 py-2 border border-amber-200 bg-white rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" size="sm" disabled={reopenPending}>
                  {reopenPending ? 'Reopening decision…' : 'Confirm Reopen Decision'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={reopenPending}
                  onClick={() => {
                    setReopenClientError('');
                    setMode('view');
                  }}
                >
                  Keep Closed
                </Button>
              </div>
            </form>
          )}

          {/* Close Decision Confirmation Panel (Admins/Owners only) */}
          {mode === 'close' && isWorkspaceAdmin && canVote && (
            <form
              action={closeAction}
              className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-4"
            >
              <input type="hidden" name="decisionId" value={decision.id} />
              <div>
                <h2 className="text-base font-semibold text-amber-950">
                  Close voting on &ldquo;{decision.title}&rdquo;?
                </h2>
                <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                  Closing disables further voting and finalizes the current result (
                  <strong>
                    {totalVotes} total vote{totalVotes === 1 ? '' : 's'}
                  </strong>
                  ). Final vote counts will remain preserved and visible to all workspace members.
                </p>
              </div>

              {closeState?.error && (
                <div
                  role="alert"
                  className="bg-white border border-red-300 text-red-700 text-xs px-3 py-2 rounded-lg"
                >
                  {closeState.error}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" size="sm" disabled={closePending}>
                  {closePending ? 'Closing decision…' : 'Confirm Close Decision'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={closePending}
                  onClick={() => setMode('view')}
                >
                  Keep Open
                </Button>
              </div>
            </form>
          )}

          {/* Delete Confirmation Panel */}
          {mode === 'delete' && (
            <form
              action={deleteAction}
              className="bg-red-50 border border-red-200 rounded-xl p-5 space-y-4"
            >
              <input type="hidden" name="decisionId" value={decision.id} />
              <div>
                <h2 className="text-base font-semibold text-red-900">
                  Delete &ldquo;{decision.title}&rdquo;?
                </h2>
                <p className="text-xs text-red-700 mt-1 leading-relaxed">
                  This permanently deletes this decision and its{' '}
                  <strong>{decision.options.length}</strong> option
                  {decision.options.length === 1 ? '' : 's'}. This action cannot be undone.
                </p>
              </div>

              {deleteState?.error && (
                <div
                  role="alert"
                  className="bg-white border border-red-300 text-red-700 text-xs px-3 py-2 rounded-lg"
                >
                  {deleteState.error}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" variant="danger" size="sm" disabled={deletePending}>
                  {deletePending ? 'Deleting decision…' : 'Confirm Delete'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={deletePending}
                  onClick={() => setMode('view')}
                >
                  Keep Decision
                </Button>
              </div>
            </form>
          )}

          {/* Edit Decision & Options Form */}
          {mode === 'edit' && canEditContent && (
            <form
              key={`${decision.id}-${decision.title}-${decision.status}-${decision.deadline ?? ''}`}
              action={editAction}
              onSubmit={handleEditSubmit}
              noValidate
              className="bg-white border border-gray-200 rounded-xl p-5 sm:p-6 space-y-5"
            >
              <input type="hidden" name="decisionId" value={decision.id} />

              <div>
                <h2 className="text-base font-semibold text-gray-900">Edit Decision &amp; Options</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Update the decision details or modify its options in PostgreSQL.
                </p>
              </div>

              {editError && (
                <div
                  role="alert"
                  className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2.5 rounded-lg"
                >
                  {editError}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label htmlFor="edit-title" className="block text-sm font-medium text-gray-700 mb-1">
                    Decision title <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="edit-title"
                    name="title"
                    type="text"
                    required
                    maxLength={120}
                    defaultValue={decision.title}
                    onChange={() => {
                      if (clientError) setClientError('');
                    }}
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label htmlFor="edit-description" className="block text-sm font-medium text-gray-700 mb-1">
                    Description
                  </label>
                  <textarea
                    id="edit-description"
                    name="description"
                    rows={3}
                    maxLength={2000}
                    defaultValue={decision.description}
                    onChange={() => {
                      if (clientError) setClientError('');
                    }}
                    className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="edit-status" className="block text-sm font-medium text-gray-700 mb-1">
                      Status
                    </label>
                    <select
                      id="edit-status"
                      name="status"
                      defaultValue={decision.status as DecisionStatus}
                      className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {((isWorkspaceAdmin && !activeFinalization) || decision.status !== 'closed') && (
                        <>
                          <option value="open">Open</option>
                          <option value="voting">Voting</option>
                        </>
                      )}
                      {(isWorkspaceAdmin || decision.status === 'closed') && (
                        <option value="closed">Closed</option>
                      )}
                    </select>
                    {activeFinalization ? (
                      <p className="text-[11px] text-purple-600 mt-1">
                        To reopen a finalized decision, use &ldquo;Reopen Decision&rdquo; above so the
                        finalization record is preserved.
                      </p>
                    ) : (
                      !isWorkspaceAdmin && (
                        <p className="text-[11px] text-gray-400 mt-1">
                          Only workspace owners or admins can close or reopen decisions.
                        </p>
                      )
                    )}
                  </div>

                  <div>
                    <label htmlFor="edit-deadline" className="block text-sm font-medium text-gray-700 mb-1">
                      Deadline (optional)
                    </label>
                    <input
                      id="edit-deadline"
                      name="deadline"
                      type="date"
                      defaultValue={formatDateInputValue(decision.deadline)}
                      className="w-full px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <DecisionEditOptionsFields
                key={optionsSignature}
                initialOptions={decision.options}
                onOptionChange={() => {
                  if (clientError) setClientError('');
                }}
              />

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button type="submit" size="sm" disabled={editPending}>
                  {editPending ? 'Saving changes…' : 'Save Changes'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setClientError('');
                    setShowEditFeedback(false);
                    setMode('view');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Main Details Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Options & Evidence */}
        <div className="md:col-span-2 space-y-6 min-w-0">
          <div className="bg-white border border-gray-200 rounded-xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-gray-900">
                  Decision Options ({decision.options.length})
                </h2>
                <Badge
                  label={
                    results.isClosed && results.totalVotes > 0
                      ? `Final · ${results.statusHeadline}`
                      : results.statusHeadline
                  }
                  color={
                    results.resultState === 'leading'
                      ? 'indigo'
                      : results.resultState === 'tie'
                        ? 'yellow'
                        : 'gray'
                  }
                />
              </div>
              <span className="text-xs font-medium text-gray-500 bg-gray-100 px-2.5 py-1 rounded-full">
                {totalVotes} total vote{totalVotes === 1 ? '' : 's'}
              </span>
            </div>

            {!canVote && (
              <div
                role="status"
                className="mb-4 rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-xs text-gray-700"
              >
                <strong>Final Results:</strong> Voting is closed for this decision. Final vote counts
                are locked and preserved below.
              </div>
            )}

            {userVoteLoadError && !voteFeedback && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800"
              >
                {userVoteLoadError}
              </div>
            )}

            {voteFeedback && (
              <div
                role={voteFeedback.type === 'error' ? 'alert' : 'status'}
                className={`mb-4 rounded-lg border px-3.5 py-2.5 text-xs ${
                  voteFeedback.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-green-50 border-green-200 text-green-700'
                }`}
              >
                {voteFeedback.type === 'success' ? `✅ ${voteFeedback.text}` : voteFeedback.text}
              </div>
            )}

            {decision.options.length === 0 ? (
              <div className="border border-dashed border-gray-200 rounded-xl p-6 text-center text-sm text-gray-400">
                No options found for this decision.
              </div>
            ) : (
              <ul className="space-y-4">
                {decision.options.map((option, index) => {
                  const metric = metricsByOptionId.get(option.id);
                  const voteCount = metric?.votes ?? 0;
                  const voteShare = metric?.percentage ?? 0;
                  const isLeader = Boolean(metric?.isLeader);
                  const isTiedLeader = Boolean(metric?.isTiedLeader);
                  const isSelectedOutcome = activeFinalization?.selected_option_id === option.id;
                  const isUserChoice = selectedOptionId === option.id;
                  const isVotingThis = votePending && votingOptionId === option.id;

                  return (
                    <li
                      key={option.id}
                      className={`p-4 sm:p-5 rounded-xl border transition-colors ${
                        isSelectedOutcome
                          ? 'border-purple-300 bg-purple-50/40'
                          : isUserChoice
                            ? 'border-emerald-300 bg-emerald-50/40'
                            : isLeader
                              ? 'border-indigo-300 bg-indigo-50/40'
                              : isTiedLeader
                                ? 'border-amber-300 bg-amber-50/40'
                                : 'border-gray-200 bg-gray-50/60'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start sm:items-center gap-3 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              isSelectedOutcome
                                ? 'bg-purple-600 text-white'
                                : isLeader
                                  ? 'bg-indigo-600 text-white'
                                  : isTiedLeader
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-indigo-100 text-indigo-700'
                            }`}
                          >
                            {index + 1}
                          </span>
                          <div className="min-w-0 flex flex-wrap items-center gap-2">
                            <span className="text-sm sm:text-base font-semibold text-gray-900 break-words min-w-0">
                              {option.label}
                            </span>
                            {isSelectedOutcome && <Badge label="Selected Outcome" color="purple" />}
                            {isUserChoice && <Badge label="Your Vote" color="green" />}
                            {isLeader && (
                              <Badge
                                label={results.isClosed ? 'Final Leader' : 'Leading Option'}
                                color="indigo"
                              />
                            )}
                            {isTiedLeader && <Badge label="Tie" color="yellow" />}
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-10 sm:pl-0">
                          <span className="text-xs font-semibold text-gray-700 bg-white border border-gray-200 px-2.5 py-1 rounded-full">
                            {voteCount} vote{voteCount === 1 ? '' : 's'} ({voteShare}%)
                          </span>

                          {canVote && (
                            <Button
                              type="button"
                              size="sm"
                              variant={isUserChoice ? 'secondary' : 'outline'}
                              disabled={votePending || isUserChoice}
                              aria-pressed={isUserChoice}
                              onClick={() => handleVote(option.id)}
                            >
                              {isVotingThis
                                ? selectedOptionId !== null
                                  ? 'Switching…'
                                  : 'Voting…'
                                : isUserChoice
                                  ? 'Selected ✓'
                                  : selectedOptionId !== null
                                    ? 'Switch Vote'
                                    : 'Vote'}
                            </Button>
                          )}
                        </div>
                      </div>

                      <div
                        role="progressbar"
                        aria-label={`${option.label} vote share`}
                        aria-valuenow={voteShare}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="mt-3 h-2 w-full rounded-full bg-gray-200 overflow-hidden"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isLeader
                              ? 'bg-indigo-600'
                              : isTiedLeader
                                ? 'bg-amber-500'
                                : 'bg-indigo-400'
                          }`}
                          style={{ width: `${voteShare}%` }}
                        />
                      </div>

                      <OptionPointsSection
                        decisionId={decision.id}
                        optionId={option.id}
                        optionLabel={option.label}
                        workspaceId={decision.workspace_id}
                        points={optionPoints.filter((p) => p.decision_option_id === option.id)}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <EvidenceSection
            decisionId={decision.id}
            workspaceId={decision.workspace_id}
            evidence={evidence}
          />

          <ActionItemsSection
            decisionId={decision.id}
            currentUserId={currentUserId}
            isWorkspaceAdmin={isWorkspaceAdmin}
            actionItems={actionItems}
            loadError={actionItemsLoadError}
            assignees={workspaceAssignees}
          />

          {pastFinalizations.length > 0 && (
            <section
              aria-labelledby="finalization-history-heading"
              className="bg-white border border-gray-200 rounded-xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 id="finalization-history-heading" className="font-semibold text-gray-900 text-sm">
                  Previous Finalizations ({pastFinalizations.length})
                </h2>
                <Badge label="Preserved History" color="gray" />
              </div>

              <ul className="space-y-3">
                {pastFinalizations.map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-lg border border-gray-200 bg-gray-50 p-4 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-gray-900">
                        Outcome: {entry.selected_option_label}
                      </span>
                      <Badge label="Reopened" color="yellow" />
                    </div>
                    <p className="text-gray-700 leading-relaxed whitespace-pre-line break-words">
                      {entry.explanation}
                    </p>
                    <div className="text-[11px] text-gray-500">
                      Finalized by {entry.finalizedByName} on {formatDateTime(entry.finalized_at)}
                    </div>
                    {entry.reopened_at && (
                      <div className="rounded bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 space-y-0.5">
                        <div>
                          Reopened by {entry.reopenedByName ?? 'Workspace Admin'} on{' '}
                          {formatDateTime(entry.reopened_at)}
                        </div>
                        {entry.reopen_reason && (
                          <div className="break-words">
                            <span className="font-semibold">Reason:</span> {entry.reopen_reason}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Decision Insights & Navigation Sidebar */}
        <div className="space-y-4 min-w-0">
          <section
            aria-labelledby="decision-insights-heading"
            className="bg-white border border-gray-200 rounded-xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="decision-insights-heading" className="font-semibold text-gray-900 text-sm">
                Decision Insights
              </h3>
              <Badge
                label={results.isClosed ? 'Final Results' : 'Live Voting'}
                color={results.isClosed ? 'gray' : 'green'}
              />
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-3 py-1.5 border-b border-gray-100">
                <dt className="text-gray-500">Voting status</dt>
                <dd className="font-semibold text-gray-900">
                  {isFormallyFinalized
                    ? 'Finalized'
                    : results.isClosed
                      ? 'Closed'
                      : decision.status === 'voting'
                        ? isReopened
                          ? 'Reopened (Voting)'
                          : 'Open (Voting)'
                        : isReopened
                          ? 'Reopened (Open)'
                          : 'Open'}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3 py-1.5 border-b border-gray-100">
                <dt className="text-gray-500">Total votes</dt>
                <dd className="font-semibold text-gray-900">{totalVotes}</dd>
              </div>

              <div className="flex items-center justify-between gap-3 py-1.5 border-b border-gray-100">
                <dt className="text-gray-500">Result state</dt>
                <dd className="font-semibold text-gray-900">{results.statusHeadline}</dd>
              </div>

              <div className="py-1.5 border-b border-gray-100 space-y-1">
                <dt className="text-gray-500">
                  {results.resultState === 'tie' ? 'Tied top options' : 'Leading option'}
                </dt>
                <dd className="font-semibold text-gray-900 break-words">
                  {results.resultState === 'no_votes'
                    ? 'No votes yet'
                    : results.resultState === 'tie'
                      ? results.leadingOptions.map((opt) => `${opt.label} (${opt.votes})`).join(', ')
                      : `${results.leadingOptions[0].label} (${results.leadingOptions[0].votes} vote${
                          results.leadingOptions[0].votes === 1 ? '' : 's'
                        }, ${results.leadingOptions[0].percentage}%)`}
                </dd>
              </div>

              <div className="py-1 space-y-1">
                <dt className="text-gray-500">Top-option margin</dt>
                <dd className="font-semibold text-gray-900 break-words">
                  {results.resultState === 'no_votes' || results.voteDifference === null
                    ? '—'
                    : results.resultState === 'tie'
                      ? `0 votes (tied at ${results.topVoteCount})`
                      : `+${results.voteDifference} vote${
                          results.voteDifference === 1 ? '' : 's'
                        }${results.runnerUpOption ? ` ahead of ${results.runnerUpOption.label}` : ''}`}
                </dd>
              </div>
            </dl>

            <p className="text-[11px] text-gray-400 leading-relaxed pt-1 border-t border-gray-100">
              {results.isClosed
                ? 'Voting is closed. Aggregate counts are finalized, and individual ballots remain private.'
                : 'Secret ballot: one vote per member, switchable while open. Only you can see which option you selected; only aggregate counts are shared.'}
            </p>
          </section>

          <section
            aria-labelledby="recent-activity-preview-heading"
            className="bg-white border border-gray-200 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="recent-activity-preview-heading" className="font-semibold text-gray-900 text-sm">
                Recent Activity
              </h3>
              <Link
                href={`/decisions/${decision.id}/history`}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
              >
                Full history →
              </Link>
            </div>

            {activitiesLoadError ? (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                {activitiesLoadError}
              </p>
            ) : recentActivities.length === 0 ? (
              <p className="text-xs text-gray-400">No recorded activity yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {recentActivities.slice(0, 5).map((act) => {
                  const meta = ACTIVITY_TYPE_META[act.activity_type];
                  return (
                    <li
                      key={act.id}
                      className="text-xs border-b border-gray-100 last:border-b-0 pb-2 last:pb-0 space-y-0.5"
                    >
                      <p className="text-gray-800 break-words">
                        <span className="mr-1" aria-hidden="true">
                          {meta.icon}
                        </span>
                        <span className="font-medium">{act.actorName}:</span> {act.summary}
                      </p>
                      <p className="text-[11px] text-gray-400">
                        {formatActivityTimestamp(act.created_at)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-2.5">
            <h3 className="font-semibold text-gray-900 text-sm mb-2">Quick Navigation</h3>
            <Button
              href={`/decisions/${decision.id}/history`}
              variant="outline"
              size="sm"
              fullWidth
            >
              📜 History &amp; Review
            </Button>
            <Button
              href={`/decisions/new?workspaceId=${decision.workspace_id}`}
              variant="outline"
              size="sm"
              fullWidth
            >
              + New Decision
            </Button>
            <Button
              href={`/workspaces/${decision.workspace_id}`}
              variant="secondary"
              size="sm"
              fullWidth
            >
              ← Back to {workspaceName}
            </Button>
            <Button href="/decisions" variant="ghost" size="sm" fullWidth>
              View All Decisions
            </Button>
          </div>
        </div>
      </div>

      {/* Smart Recommendations & Decision Insights */}
      <div className="mt-6">
        <SmartInsightsSection
          options={decision.options}
          status={decision.status}
          evidence={evidence}
          optionPoints={optionPoints}
          eligibleMemberCount={eligibleMemberCount}
          activeFinalization={activeFinalization}
          finalizationLoadError={finalizationLoadError}
        />
      </div>
    </div>
  );
}
