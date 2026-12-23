'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { requireUser, verifyCallerIsWorkspaceAdmin } from '@/app/lib/auth';
import type { DecisionStatus } from '@/app/lib/types';

export interface DecisionActionState {
  error?: string;
  success?: string;
}

export interface VoteActionState {
  error?: string;
  success?: string;
  decisionId?: number;
  optionId?: number;
  optionVotes?: number;
  totalVotes?: number;
  previousOptionId?: number | null;
  voteChanged?: boolean;
}

const VALID_STATUSES: DecisionStatus[] = ['open', 'voting', 'closed'];

function validateDecisionInputs(
  titleRaw: FormDataEntryValue | null,
  descriptionRaw: FormDataEntryValue | null,
  statusRaw: FormDataEntryValue | null,
  deadlineRaw: FormDataEntryValue | null,
  optionLabelsRaw: string[]
) {
  const title = String(titleRaw ?? '').trim();
  const description = String(descriptionRaw ?? '').trim();
  const statusInput = String(statusRaw ?? 'open').trim() as DecisionStatus;
  const deadlineText = String(deadlineRaw ?? '').trim();

  if (!title || title.length < 3) {
    return { error: 'Decision title must be at least 3 characters.' } as const;
  }
  if (title.length > 120) {
    return { error: 'Decision title must be 120 characters or fewer.' } as const;
  }
  if (description.length > 2000) {
    return { error: 'Description must be 2000 characters or fewer.' } as const;
  }

  const status: DecisionStatus = VALID_STATUSES.includes(statusInput) ? statusInput : 'open';

  let deadline: string | null = null;
  if (deadlineText) {
    const parsedDate = new Date(deadlineText);
    if (Number.isNaN(parsedDate.getTime())) {
      return { error: 'Please provide a valid deadline date.' } as const;
    }
    deadline = parsedDate.toISOString();
  }

  const cleanedOptions = optionLabelsRaw.map((o) => o.trim()).filter(Boolean);
  if (cleanedOptions.length < 2) {
    return { error: 'Please provide at least 2 non-empty options.' } as const;
  }
  if (cleanedOptions.length > 8) {
    return { error: 'You can add up to 8 options per decision.' } as const;
  }
  if (cleanedOptions.some((label) => label.length > 120)) {
    return { error: 'Each option must be 120 characters or fewer.' } as const;
  }

  const lowerSet = new Set(cleanedOptions.map((o) => o.toLowerCase()));
  if (lowerSet.size !== cleanedOptions.length) {
    return { error: 'Option labels must be unique.' } as const;
  }

  return { title, description, status, deadline, cleanedOptions } as const;
}

export async function createDecisionAction(
  _prevState: DecisionActionState | undefined,
  formData: FormData
): Promise<DecisionActionState> {
  const user = await requireUser();

  const workspaceId = Number(formData.get('workspaceId'));
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    return { error: 'Please select a valid workspace.' };
  }

  const optionLabels = formData.getAll('options').map((o) => String(o));
  const parsed = validateDecisionInputs(
    formData.get('title'),
    formData.get('description'),
    formData.get('status'),
    formData.get('deadline'),
    optionLabels
  );

  if ('error' in parsed) {
    return { error: parsed.error };
  }

  const supabase = await createClient();

  const { data: decision, error: decisionError } = await supabase
    .from('decisions')
    .insert({
      workspace_id: workspaceId,
      created_by: user.id,
      title: parsed.title,
      description: parsed.description,
      status: parsed.status,
      deadline: parsed.deadline,
    })
    .select('id')
    .single();

  if (decisionError || !decision) {
    return {
      error:
        decisionError?.message ??
        'Could not create decision. Make sure you belong to this workspace.',
    };
  }

  const optionRows = parsed.cleanedOptions.map((label) => ({
    decision_id: decision.id,
    label,
  }));

  const { error: optionsError } = await supabase
    .from('decision_options')
    .insert(optionRows);

  if (optionsError) {
    // Roll back orphan decision if inserting options failed
    await supabase.from('decisions').delete().eq('id', decision.id);
    return { error: optionsError.message };
  }

  revalidatePath('/', 'layout');
  revalidatePath('/dashboard');
  revalidatePath('/decisions');
  revalidatePath('/workspaces');
  revalidatePath(`/workspaces/${workspaceId}`);
  revalidatePath('/notifications');
  redirect(`/decisions/${decision.id}`);
}

export async function updateDecisionAction(
  _prevState: DecisionActionState | undefined,
  formData: FormData
): Promise<DecisionActionState> {
  const user = await requireUser();

  const decisionId = Number(formData.get('decisionId'));
  if (!Number.isSafeInteger(decisionId) || decisionId <= 0) {
    return { error: 'Invalid decision ID.' };
  }

  const rawOptionIds = formData.getAll('optionIds').map((v) => String(v).trim());
  const rawOptionLabels = formData.getAll('optionLabels').map((v) => String(v));

  const pairedOptions: { id: number | null; label: string }[] = [];
  for (let i = 0; i < rawOptionLabels.length; i++) {
    const label = rawOptionLabels[i].trim();
    if (!label) continue;
    const parsedId = Number(rawOptionIds[i]);
    pairedOptions.push({
      id: Number.isSafeInteger(parsedId) && parsedId > 0 ? parsedId : null,
      label,
    });
  }

  const parsed = validateDecisionInputs(
    formData.get('title'),
    formData.get('description'),
    formData.get('status'),
    formData.get('deadline'),
    pairedOptions.map((o) => o.label)
  );

  if ('error' in parsed) {
    return { error: parsed.error };
  }

  const supabase = await createClient();

  const { data: existingDecision, error: fetchErr } = await supabase
    .from('decisions')
    .select('id, workspace_id, status')
    .eq('id', decisionId)
    .maybeSingle();

  if (fetchErr || !existingDecision) {
    return { error: 'Decision not found or you do not have permission to edit it.' };
  }

  if (existingDecision.status === 'closed') {
    const { data: activeFin, error: finErr } = await supabase
      .from('decision_finalizations')
      .select('id')
      .eq('decision_id', existingDecision.id)
      .eq('is_active', true)
      .maybeSingle();

    const isMissingFinTable =
      Boolean(finErr) &&
      ((finErr?.code ?? '') === '42P01' ||
        (finErr?.code ?? '') === 'PGRST205' ||
        (finErr?.message ?? '').includes('decision_finalizations'));

    if (finErr && !isMissingFinTable) {
      return { error: 'Unable to verify finalization status right now. Please try again.' };
    }

    if (activeFin) {
      return {
        error:
          'This decision is finalized. Reopen it first before editing its details or options.',
      };
    }
  }

  // Only workspace owners/admins may close or reopen a decision
  const statusCrossesClosed =
    (existingDecision.status !== 'closed' && parsed.status === 'closed') ||
    (existingDecision.status === 'closed' && parsed.status !== 'closed');

  if (statusCrossesClosed) {
    const authz = await verifyCallerIsWorkspaceAdmin(
      supabase,
      existingDecision.workspace_id,
      user.id
    );
    if (!authz.ownerId || !authz.isAdmin) {
      return {
        error:
          parsed.status === 'closed'
            ? 'Only workspace owners or admins can close a decision.'
            : 'Only workspace owners or admins can reopen a closed decision.',
      };
    }
  }

  // Update the decision row (RLS ensures only creator or workspace admin can update)
  const { data: updatedDecision, error: updateError } = await supabase
    .from('decisions')
    .update({
      title: parsed.title,
      description: parsed.description,
      status: parsed.status,
      deadline: parsed.deadline,
    })
    .eq('id', decisionId)
    .select('id, workspace_id')
    .maybeSingle();

  if (updateError) {
    return { error: updateError.message };
  }
  if (!updatedDecision) {
    return { error: 'Decision not found or you do not have permission to edit it.' };
  }

  // Sync decision_options: delete removed, update modified, insert new
  const { data: existingOptions, error: fetchOptErr } = await supabase
    .from('decision_options')
    .select('id, label')
    .eq('decision_id', decisionId);

  if (fetchOptErr) {
    return { error: fetchOptErr.message };
  }

  const existingById = new Map((existingOptions ?? []).map((o) => [o.id, o.label]));
  const keptIds = new Set(
    pairedOptions.map((o) => o.id).filter((id): id is number => id !== null && existingById.has(id))
  );

  const idsToDelete = [...existingById.keys()].filter((id) => !keptIds.has(id));
  if (idsToDelete.length > 0) {
    const { error: delErr } = await supabase
      .from('decision_options')
      .delete()
      .in('id', idsToDelete)
      .eq('decision_id', decisionId);
    if (delErr) {
      return { error: delErr.message };
    }
  }

  for (const opt of pairedOptions) {
    if (opt.id !== null && existingById.has(opt.id)) {
      if (existingById.get(opt.id) !== opt.label) {
        const { error: updOptErr } = await supabase
          .from('decision_options')
          .update({ label: opt.label })
          .eq('id', opt.id)
          .eq('decision_id', decisionId);
        if (updOptErr) {
          return { error: updOptErr.message };
        }
      }
    }
  }

  const toInsert = pairedOptions
    .filter((opt) => opt.id === null || !existingById.has(opt.id))
    .map((opt) => ({
      decision_id: decisionId,
      label: opt.label,
    }));

  if (toInsert.length > 0) {
    const { error: insErr } = await supabase
      .from('decision_options')
      .insert(toInsert);
    if (insErr) {
      return { error: insErr.message };
    }
  }

  revalidatePath('/dashboard');
  revalidatePath('/decisions');
  revalidatePath(`/decisions/${decisionId}`);
  revalidatePath(`/decisions/${decisionId}/history`);
  revalidatePath(`/decisions/${decisionId}/report`);
  revalidatePath(`/workspaces/${updatedDecision.workspace_id}`);

  return { success: 'Decision updated successfully.' };
}

export async function deleteDecisionAction(
  _prevState: DecisionActionState | undefined,
  formData: FormData
): Promise<DecisionActionState> {
  await requireUser();

  const decisionId = Number(formData.get('decisionId'));
  if (!Number.isInteger(decisionId) || decisionId <= 0) {
    return { error: 'Invalid decision ID.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('decisions')
    .delete()
    .eq('id', decisionId)
    .select('id, workspace_id')
    .maybeSingle();

  if (error) {
    return { error: error.message };
  }
  if (!data) {
    return { error: 'Decision not found or you do not have permission to delete it.' };
  }

  revalidatePath('/', 'layout');
  revalidatePath('/dashboard');
  revalidatePath('/decisions');
  revalidatePath('/workspaces');
  revalidatePath(`/workspaces/${data.workspace_id}`);
  revalidatePath('/notifications');

  redirect(`/workspaces/${data.workspace_id}?decisionDeleted=1`);
}

/**
 * Casts or switches the authenticated user's single vote on an unclosed decision
 * via the atomic SECURITY DEFINER cast_decision_vote(p_option_id) RPC.
 */
export async function voteDecisionOptionAction(
  _prevState: VoteActionState | undefined,
  formData: FormData
): Promise<VoteActionState> {
  await requireUser();

  const decisionId = Number(formData.get('decisionId'));
  const optionId = Number(formData.get('optionId'));

  if (!Number.isSafeInteger(decisionId) || decisionId <= 0) {
    return { error: 'Invalid decision ID.' };
  }
  if (!Number.isSafeInteger(optionId) || optionId <= 0) {
    return { error: 'Invalid option ID.' };
  }

  const supabase = await createClient();

  const { data: optionRow, error: optionErr } = await supabase
    .from('decision_options')
    .select('id, decision_id, label, decisions!inner(id, workspace_id, status)')
    .eq('id', optionId)
    .eq('decision_id', decisionId)
    .maybeSingle();

  if (optionErr || !optionRow) {
    return {
      error: 'Decision option not found or you do not have permission to vote here.',
    };
  }

  const parentDecision = Array.isArray(optionRow.decisions)
    ? optionRow.decisions[0]
    : optionRow.decisions;

  if (!parentDecision) {
    return { error: 'Parent decision could not be verified.' };
  }

  if (parentDecision.status === 'closed') {
    return { error: 'Voting is closed for this decision.' };
  }

  const { data: rpcRows, error: voteError } = await supabase.rpc('cast_decision_vote', {
    p_option_id: optionRow.id,
  });

  if (voteError) {
    const code = voteError.code ?? '';
    const msg = voteError.message ?? '';

    if (msg.includes('Voting is closed')) {
      return { error: 'Voting is closed for this decision.' };
    }
    if (
      code === '42501' ||
      msg.includes('member of this workspace') ||
      msg.includes('Authentication required')
    ) {
      return { error: 'You do not have permission to vote in this workspace.' };
    }
    if (code === 'P0002' || msg.includes('not found')) {
      return { error: 'Decision option not found or voting is unavailable.' };
    }

    console.error('[voteDecisionOptionAction] Voting RPC failed', {
      operation: 'cast_decision_vote',
      code: code || 'UNKNOWN',
    });

    return {
      error: 'Unable to record your vote right now. Please try again.',
    };
  }

  const voteResult = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
  if (
    !voteResult ||
    typeof voteResult.decision_id !== 'number' ||
    typeof voteResult.option_id !== 'number' ||
    typeof voteResult.option_votes !== 'number' ||
    typeof voteResult.total_votes !== 'number' ||
    typeof voteResult.vote_changed !== 'boolean'
  ) {
    console.error('[voteDecisionOptionAction] Invalid RPC response shape', {
      operation: 'cast_decision_vote',
      code: 'INVALID_RESPONSE',
    });
    return { error: 'Could not verify the recorded vote result.' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/decisions');
  revalidatePath(`/decisions/${voteResult.decision_id}`);
  revalidatePath(`/decisions/${voteResult.decision_id}/history`);
  revalidatePath(`/decisions/${voteResult.decision_id}/report`);
  revalidatePath(`/workspaces/${parentDecision.workspace_id}`);

  const previousOptionId =
    typeof voteResult.previous_option_id === 'number'
      ? voteResult.previous_option_id
      : null;

  let successMessage: string;
  if (!voteResult.vote_changed) {
    successMessage = `Your vote for "${optionRow.label}" is already recorded.`;
  } else if (previousOptionId !== null) {
    successMessage = `Vote switched to "${optionRow.label}".`;
  } else {
    successMessage = `Vote recorded for "${optionRow.label}".`;
  }

  return {
    success: successMessage,
    decisionId: voteResult.decision_id,
    optionId: voteResult.option_id,
    optionVotes: voteResult.option_votes,
    totalVotes: voteResult.total_votes,
    previousOptionId,
    voteChanged: voteResult.vote_changed,
  };
}

/**
 * Closes an open or voting decision so voting is disabled while final vote counts
 * remain preserved. Restricted strictly to verified Workspace Owners/Admins.
 */
export async function closeDecisionAction(
  _prevState: DecisionActionState | undefined,
  formData: FormData
): Promise<DecisionActionState> {
  const user = await requireUser();

  const decisionId = Number(formData.get('decisionId'));
  if (!Number.isSafeInteger(decisionId) || decisionId <= 0) {
    return { error: 'Invalid decision ID.' };
  }

  const supabase = await createClient();

  const { data: existingDecision, error: fetchErr } = await supabase
    .from('decisions')
    .select('id, workspace_id, title, status')
    .eq('id', decisionId)
    .maybeSingle();

  if (fetchErr || !existingDecision) {
    return { error: 'Decision not found or you do not have access to this workspace.' };
  }

  const authz = await verifyCallerIsWorkspaceAdmin(
    supabase,
    existingDecision.workspace_id,
    user.id
  );
  if (!authz.ownerId || !authz.isAdmin) {
    return { error: 'Only workspace owners or admins can close decisions.' };
  }

  if (existingDecision.status === 'closed') {
    return { error: 'This decision is already closed.' };
  }

  const { data: closedDecision, error: updateError } = await supabase
    .from('decisions')
    .update({ status: 'closed' })
    .eq('id', existingDecision.id)
    .eq('workspace_id', existingDecision.workspace_id)
    .select('id, workspace_id, title')
    .maybeSingle();

  if (updateError) {
    return { error: 'Could not close this decision. Please check your permissions.' };
  }
  if (!closedDecision) {
    return { error: 'Decision not found or you do not have permission to close it.' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/decisions');
  revalidatePath(`/decisions/${decisionId}`);
  revalidatePath(`/decisions/${decisionId}/history`);
  revalidatePath(`/decisions/${decisionId}/report`);
  revalidatePath(`/workspaces/${closedDecision.workspace_id}`);

  return {
    success: `"${closedDecision.title}" is now closed. Final vote counts are preserved and voting is disabled.`,
  };
}

/**
 * Formally finalizes a decision by recording the selected option and final
 * explanation through the atomic SECURITY DEFINER finalize_decision RPC.
 * Restricted strictly to Workspace Owners/Admins.
 */
export async function finalizeDecisionAction(
  _prevState: DecisionActionState | undefined,
  formData: FormData
): Promise<DecisionActionState> {
  const user = await requireUser();

  const decisionId = Number(formData.get('decisionId'));
  const selectedOptionId = Number(formData.get('selectedOptionId'));
  const explanation = String(formData.get('explanation') ?? '').trim();

  if (!Number.isSafeInteger(decisionId) || decisionId <= 0) {
    return { error: 'Invalid decision ID.' };
  }
  if (!Number.isSafeInteger(selectedOptionId) || selectedOptionId <= 0) {
    return { error: 'Please select the winning decision option.' };
  }
  if (explanation.length < 5) {
    return { error: 'Final decision explanation must be at least 5 characters.' };
  }
  if (explanation.length > 2000) {
    return { error: 'Final decision explanation must be 2000 characters or fewer.' };
  }

  const supabase = await createClient();

  const { data: existingDecision, error: fetchErr } = await supabase
    .from('decisions')
    .select('id, workspace_id, title')
    .eq('id', decisionId)
    .maybeSingle();

  if (fetchErr || !existingDecision) {
    return { error: 'Decision not found or you do not have access to this workspace.' };
  }

  const authz = await verifyCallerIsWorkspaceAdmin(
    supabase,
    existingDecision.workspace_id,
    user.id
  );
  if (!authz.ownerId || !authz.isAdmin) {
    return { error: 'Only workspace owners or admins can finalize decisions.' };
  }

  const { data: rpcRows, error: rpcError } = await supabase.rpc('finalize_decision', {
    p_decision_id: decisionId,
    p_option_id: selectedOptionId,
    p_explanation: explanation,
  });

  if (rpcError) {
    const code = rpcError.code ?? '';
    const msg = rpcError.message ?? '';

    if (msg.includes('already finalized')) {
      return {
        error: 'This decision is already finalized. Reopen it before recording a new final decision.',
      };
    }
    if (code === '42501') {
      return { error: 'Only workspace owners or admins can finalize decisions.' };
    }
    if (code === 'P0002') {
      return { error: 'Selected decision option was not found.' };
    }
    if (code === '22023') {
      return { error: 'Please select a valid option and provide an explanation (5-2000 characters).' };
    }
    if (code === 'PGRST202' || code === '42883' || code === '42P01') {
      return {
        error:
          'Decision finalization requires migration 20261219000001_decision_finalization.sql to be applied in Supabase.',
      };
    }

    console.error('[finalizeDecisionAction] Finalize RPC failed', {
      operation: 'finalize_decision',
      code: code || 'UNKNOWN',
    });
    return { error: 'Unable to finalize this decision right now. Please try again.' };
  }

  const result = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
  if (!result || typeof result.finalization_id !== 'number') {
    console.error('[finalizeDecisionAction] Invalid RPC response payload', {
      operation: 'finalize_decision',
      code: 'INVALID_RESPONSE',
    });
    return { error: 'Could not verify the saved decision finalization.' };
  }

  revalidatePath('/', 'layout');
  revalidatePath('/dashboard');
  revalidatePath('/decisions');
  revalidatePath(`/decisions/${decisionId}`);
  revalidatePath(`/decisions/${decisionId}/history`);
  revalidatePath(`/decisions/${decisionId}/report`);
  revalidatePath(`/workspaces/${existingDecision.workspace_id}`);
  revalidatePath('/notifications');

  return {
    success: `"${existingDecision.title}" finalized with "${result.selected_option_label}".`,
  };
}

/**
 * Reopens a closed/finalized decision for voting or open input while preserving
 * all prior finalization details in decision_finalizations history.
 * Restricted strictly to Workspace Owners/Admins.
 */
export async function reopenDecisionAction(
  _prevState: DecisionActionState | undefined,
  formData: FormData
): Promise<DecisionActionState> {
  const user = await requireUser();

  const decisionId = Number(formData.get('decisionId'));
  const reason = String(formData.get('reason') ?? '').trim();
  const nextStatusRaw = String(formData.get('nextStatus') ?? 'voting').trim();
  const nextStatus: 'open' | 'voting' = nextStatusRaw === 'open' ? 'open' : 'voting';

  if (!Number.isSafeInteger(decisionId) || decisionId <= 0) {
    return { error: 'Invalid decision ID.' };
  }
  if (reason.length < 5) {
    return { error: 'Please provide a reason for reopening (at least 5 characters).' };
  }
  if (reason.length > 1000) {
    return { error: 'Reopen reason must be 1000 characters or fewer.' };
  }

  const supabase = await createClient();

  const { data: existingDecision, error: fetchErr } = await supabase
    .from('decisions')
    .select('id, workspace_id, title, status')
    .eq('id', decisionId)
    .maybeSingle();

  if (fetchErr || !existingDecision) {
    return { error: 'Decision not found or you do not have access to this workspace.' };
  }

  const authz = await verifyCallerIsWorkspaceAdmin(
    supabase,
    existingDecision.workspace_id,
    user.id
  );
  if (!authz.ownerId || !authz.isAdmin) {
    return { error: 'Only workspace owners or admins can reopen decisions.' };
  }

  const { data: rpcRows, error: rpcError } = await supabase.rpc('reopen_decision', {
    p_decision_id: decisionId,
    p_reason: reason,
    p_next_status: nextStatus,
  });

  if (rpcError) {
    const code = rpcError.code ?? '';
    const msg = rpcError.message ?? '';

    if (msg.includes('already open')) {
      return { error: 'This decision is already open.' };
    }
    if (code === '42501') {
      return { error: 'Only workspace owners or admins can reopen decisions.' };
    }
    if (code === '22023') {
      return { error: 'Please provide a valid reopen reason (5-1000 characters).' };
    }
    if (code === 'PGRST202' || code === '42883' || code === '42P01') {
      return {
        error:
          'Reopening finalized decisions requires migration 20261219000001_decision_finalization.sql to be applied in Supabase.',
      };
    }

    console.error('[reopenDecisionAction] Reopen RPC failed', {
      operation: 'reopen_decision',
      code: code || 'UNKNOWN',
    });
    return { error: 'Unable to reopen this decision right now. Please try again.' };
  }

  const result = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
  if (!result || typeof result.decision_id !== 'number') {
    console.error('[reopenDecisionAction] Invalid RPC response payload', {
      operation: 'reopen_decision',
      code: 'INVALID_RESPONSE',
    });
    return { error: 'Could not verify the reopened decision state.' };
  }

  revalidatePath('/', 'layout');
  revalidatePath('/dashboard');
  revalidatePath('/decisions');
  revalidatePath(`/decisions/${decisionId}`);
  revalidatePath(`/decisions/${decisionId}/history`);
  revalidatePath(`/decisions/${decisionId}/report`);
  revalidatePath(`/workspaces/${existingDecision.workspace_id}`);
  revalidatePath('/notifications');

  return {
    success: `"${existingDecision.title}" has been reopened (${nextStatus === 'voting' ? 'Voting' : 'Open'}). Previous finalization details remain preserved in history.`,
  };
}
