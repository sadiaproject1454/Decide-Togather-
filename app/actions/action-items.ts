'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/app/lib/supabase/server';
import { requireUser, verifyCallerIsWorkspaceAdmin } from '@/app/lib/auth';
import {
  normalizeActionItemStatus,
  validateActionItemInputs,
} from '@/app/lib/action-items';

export interface ActionItemMutationState {
  error?: string;
  success?: string;
  itemId?: number;
}

function mapActionItemDbError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  fallback: string
): string {
  const code = error?.code ?? '';
  const msg = error?.message ?? '';

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('relation "public.action_items" does not exist') ||
    msg.includes("Could not find the table 'public.action_items'")
  ) {
    return 'Database migration 20261219000002_action_items.sql must be applied in Supabase before using action items.';
  }

  if (
    msg.includes('Only workspace owners or admins can create action items') ||
    msg.includes('Only workspace owners or admins can modify task details') ||
    msg.includes('Only workspace admins or the assigned member') ||
    msg.includes('Assigned user must be a member of the same workspace')
  ) {
    return msg;
  }

  if (code === '42501') {
    return 'You do not have permission to perform this action.';
  }

  if (code === '22023') {
    return msg || 'Invalid action item input.';
  }

  return fallback;
}

async function verifyAssigneeBelongsToWorkspace(
  supabase: Awaited<ReturnType<typeof createClient>>,
  workspaceId: number,
  assigneeId: string
): Promise<boolean> {
  const [{ data: workspace }, { data: membership }] = await Promise.all([
    supabase
      .from('workspaces')
      .select('owner_id')
      .eq('id', workspaceId)
      .maybeSingle(),
    supabase
      .from('workspace_members')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('user_id', assigneeId)
      .maybeSingle(),
  ]);

  return Boolean(workspace?.owner_id === assigneeId || membership);
}

function revalidateActionItemPaths(decisionId: number, workspaceId: number) {
  revalidatePath('/', 'layout');
  revalidatePath('/tasks');
  revalidatePath('/dashboard');
  revalidatePath('/notifications');
  revalidatePath(`/decisions/${decisionId}`);
  revalidatePath(`/decisions/${decisionId}/history`);
  revalidatePath(`/decisions/${decisionId}/report`);
  revalidatePath(`/workspaces/${workspaceId}`);
}

export async function createActionItemAction(
  _prevState: ActionItemMutationState | undefined,
  formData: FormData
): Promise<ActionItemMutationState> {
  const user = await requireUser();

  const decisionId = Number(formData.get('decisionId'));
  if (!Number.isSafeInteger(decisionId) || decisionId <= 0) {
    return { error: 'Please select a valid decision.' };
  }

  const parsed = validateActionItemInputs({
    titleRaw: String(formData.get('title') ?? ''),
    descriptionRaw: String(formData.get('description') ?? ''),
    priorityRaw: String(formData.get('priority') ?? 'medium'),
    statusRaw: String(formData.get('status') ?? 'todo'),
    dueDateRaw: String(formData.get('dueDate') ?? ''),
    assignedToRaw: String(formData.get('assignedTo') ?? ''),
  });

  if ('error' in parsed) {
    return { error: parsed.error };
  }

  const supabase = await createClient();

  const { data: decision, error: decisionErr } = await supabase
    .from('decisions')
    .select('id, workspace_id')
    .eq('id', decisionId)
    .maybeSingle();

  if (decisionErr || !decision) {
    return {
      error: 'Decision not found or you do not have access to its workspace.',
    };
  }

  const authz = await verifyCallerIsWorkspaceAdmin(
    supabase,
    decision.workspace_id,
    user.id
  );
  if (!authz.ownerId || !authz.isAdmin) {
    return { error: 'Only workspace owners or admins can create action items.' };
  }

  if (parsed.assignedTo) {
    const belongs = await verifyAssigneeBelongsToWorkspace(
      supabase,
      decision.workspace_id,
      parsed.assignedTo
    );
    if (!belongs) {
      return {
        error: 'Assigned user must belong to the same workspace as the decision.',
      };
    }
  }

  const { data: inserted, error: insertErr } = await supabase
    .from('action_items')
    .insert({
      workspace_id: decision.workspace_id,
      decision_id: decision.id,
      title: parsed.title,
      description: parsed.description,
      assigned_to: parsed.assignedTo,
      priority: parsed.priority,
      status: parsed.status,
      due_date: parsed.dueDate,
      created_by: user.id,
    })
    .select('id')
    .single();

  if (insertErr || !inserted) {
    return {
      error: mapActionItemDbError(
        insertErr,
        'Could not create action item. Please check your permissions.'
      ),
    };
  }

  revalidateActionItemPaths(decision.id, decision.workspace_id);

  return {
    success: 'Action item created successfully.',
    itemId: inserted.id,
  };
}

export async function updateActionItemAction(
  _prevState: ActionItemMutationState | undefined,
  formData: FormData
): Promise<ActionItemMutationState> {
  const user = await requireUser();

  const actionItemId = Number(formData.get('actionItemId'));
  if (!Number.isSafeInteger(actionItemId) || actionItemId <= 0) {
    return { error: 'Invalid action item ID.' };
  }

  const parsed = validateActionItemInputs({
    titleRaw: String(formData.get('title') ?? ''),
    descriptionRaw: String(formData.get('description') ?? ''),
    priorityRaw: String(formData.get('priority') ?? 'medium'),
    statusRaw: String(formData.get('status') ?? 'todo'),
    dueDateRaw: String(formData.get('dueDate') ?? ''),
    assignedToRaw: String(formData.get('assignedTo') ?? ''),
  });

  if ('error' in parsed) {
    return { error: parsed.error };
  }

  const supabase = await createClient();

  const { data: existingItem, error: fetchErr } = await supabase
    .from('action_items')
    .select('id, workspace_id, decision_id')
    .eq('id', actionItemId)
    .maybeSingle();

  if (fetchErr) {
    return {
      error: mapActionItemDbError(
        fetchErr,
        'Unable to verify this action item right now.'
      ),
    };
  }
  if (!existingItem) {
    return {
      error: 'Action item not found or you do not have access to its workspace.',
    };
  }

  const authz = await verifyCallerIsWorkspaceAdmin(
    supabase,
    existingItem.workspace_id,
    user.id
  );
  if (!authz.ownerId || !authz.isAdmin) {
    return {
      error: 'Only workspace owners or admins can edit or assign action items.',
    };
  }

  if (parsed.assignedTo) {
    const belongs = await verifyAssigneeBelongsToWorkspace(
      supabase,
      existingItem.workspace_id,
      parsed.assignedTo
    );
    if (!belongs) {
      return {
        error: 'Assigned user must belong to the same workspace.',
      };
    }
  }

  const { data: updated, error: updateErr } = await supabase
    .from('action_items')
    .update({
      title: parsed.title,
      description: parsed.description,
      assigned_to: parsed.assignedTo,
      priority: parsed.priority,
      status: parsed.status,
      due_date: parsed.dueDate,
    })
    .eq('id', existingItem.id)
    .eq('workspace_id', existingItem.workspace_id)
    .select('id')
    .maybeSingle();

  if (updateErr) {
    return {
      error: mapActionItemDbError(updateErr, 'Could not update action item.'),
    };
  }
  if (!updated) {
    return {
      error: 'Action item not found or you do not have permission to edit it.',
    };
  }

  revalidateActionItemPaths(existingItem.decision_id, existingItem.workspace_id);

  return {
    success: 'Action item updated successfully.',
    itemId: updated.id,
  };
}

export async function updateActionItemStatusAction(
  _prevState: ActionItemMutationState | undefined,
  formData: FormData
): Promise<ActionItemMutationState> {
  const user = await requireUser();

  const actionItemId = Number(formData.get('actionItemId'));
  if (!Number.isSafeInteger(actionItemId) || actionItemId <= 0) {
    return { error: 'Invalid action item ID.' };
  }

  const nextStatus = normalizeActionItemStatus(String(formData.get('status') ?? ''));
  if (!nextStatus) {
    return { error: 'Please select a valid task status.' };
  }

  const supabase = await createClient();

  const { data: existingItem, error: fetchErr } = await supabase
    .from('action_items')
    .select('id, workspace_id, decision_id, assigned_to')
    .eq('id', actionItemId)
    .maybeSingle();

  if (fetchErr) {
    return {
      error: mapActionItemDbError(
        fetchErr,
        'Unable to update task status right now.'
      ),
    };
  }
  if (!existingItem) {
    return {
      error: 'Action item not found or you do not have access to this workspace.',
    };
  }

  const authz = await verifyCallerIsWorkspaceAdmin(
    supabase,
    existingItem.workspace_id,
    user.id
  );
  const isAssignee = existingItem.assigned_to === user.id;

  if (!authz.ownerId || (!authz.isAdmin && !isAssignee)) {
    return {
      error: 'Only workspace admins or the assigned member can update task status.',
    };
  }

  const { data: updated, error: updateErr } = await supabase
    .from('action_items')
    .update({ status: nextStatus })
    .eq('id', existingItem.id)
    .eq('workspace_id', existingItem.workspace_id)
    .select('id')
    .maybeSingle();

  if (updateErr) {
    return {
      error: mapActionItemDbError(updateErr, 'Could not update task status.'),
    };
  }
  if (!updated) {
    return {
      error: 'Action item not found or you do not have permission to update its status.',
    };
  }

  revalidateActionItemPaths(existingItem.decision_id, existingItem.workspace_id);

  return {
    success: 'Task status updated.',
    itemId: updated.id,
  };
}

export async function deleteActionItemAction(
  _prevState: ActionItemMutationState | undefined,
  formData: FormData
): Promise<ActionItemMutationState> {
  const user = await requireUser();

  const actionItemId = Number(formData.get('actionItemId'));
  if (!Number.isSafeInteger(actionItemId) || actionItemId <= 0) {
    return { error: 'Invalid action item ID.' };
  }

  const supabase = await createClient();

  const { data: existingItem, error: fetchErr } = await supabase
    .from('action_items')
    .select('id, workspace_id, decision_id')
    .eq('id', actionItemId)
    .maybeSingle();

  if (fetchErr) {
    return {
      error: mapActionItemDbError(fetchErr, 'Unable to verify action item.'),
    };
  }
  if (!existingItem) {
    return {
      error: 'Action item not found or you do not have access to its workspace.',
    };
  }

  const authz = await verifyCallerIsWorkspaceAdmin(
    supabase,
    existingItem.workspace_id,
    user.id
  );
  if (!authz.ownerId || !authz.isAdmin) {
    return { error: 'Only workspace owners or admins can delete action items.' };
  }

  const { data: deleted, error: deleteErr } = await supabase
    .from('action_items')
    .delete()
    .eq('id', existingItem.id)
    .eq('workspace_id', existingItem.workspace_id)
    .select('id')
    .maybeSingle();

  if (deleteErr) {
    return {
      error: mapActionItemDbError(deleteErr, 'Could not delete action item.'),
    };
  }
  if (!deleted) {
    return {
      error: 'Action item not found or you do not have permission to delete it.',
    };
  }

  revalidateActionItemPaths(existingItem.decision_id, existingItem.workspace_id);

  return {
    success: 'Action item deleted.',
    itemId: deleted.id,
  };
}
