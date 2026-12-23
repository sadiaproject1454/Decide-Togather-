'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/app/lib/supabase/server';
import { requireUser } from '@/app/lib/auth';
import { validateEvidenceInputs } from '@/app/lib/evidence-validation';

export interface EvidenceActionState {
  error?: string;
  success?: string;
  actionId?: number;
}

function mapEvidenceDbError(error: { code?: string; message?: string } | null, fallback: string): string {
  const msg = error?.message ?? '';
  if (
    error?.code === 'PGRST204' ||
    error?.code === '42703' ||
    msg.includes('source_urls')
  ) {
    return 'Database migration 20261129000001_evidence_multiple_source_urls.sql must be applied in Supabase before saving multiple source URLs.';
  }
  return msg || fallback;
}

export async function createEvidenceAction(
  _prevState: EvidenceActionState | undefined,
  formData: FormData
): Promise<EvidenceActionState> {
  const user = await requireUser();

  const decisionId = Number(formData.get('decisionId'));
  const workspaceId = Number(formData.get('workspaceId'));

  if (!Number.isInteger(decisionId) || decisionId <= 0) {
    return { error: 'Invalid decision ID.' };
  }
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
    return { error: 'Invalid workspace ID.' };
  }

  const parsed = validateEvidenceInputs(
    String(formData.get('title') ?? ''),
    String(formData.get('description') ?? ''),
    formData.getAll('sourceUrls').map((v) => String(v))
  );

  if ('error' in parsed) {
    return { error: parsed.error };
  }

  const supabase = await createClient();

  // Verify decision exists, is readable via RLS, and belongs to the expected workspace
  const { data: decision, error: decisionErr } = await supabase
    .from('decisions')
    .select('id, workspace_id')
    .eq('id', decisionId)
    .maybeSingle();

  if (decisionErr || !decision) {
    return { error: 'Decision not found or you do not have access to its workspace.' };
  }
  if (decision.workspace_id !== workspaceId) {
    return { error: 'Evidence cannot be linked to a decision from a different workspace.' };
  }

  const { data: inserted, error: insertErr } = await supabase
    .from('evidence')
    .insert({
      decision_id: decision.id,
      workspace_id: decision.workspace_id,
      title: parsed.title,
      description: parsed.description,
      source_urls: parsed.sourceUrls,
      created_by: user.id,
    })
    .select('id')
    .single();

  if (insertErr || !inserted) {
    return {
      error: mapEvidenceDbError(insertErr, 'Could not add evidence. Please check your permissions.'),
    };
  }

  revalidatePath(`/decisions/${decision.id}`);
  revalidatePath(`/decisions/${decision.id}/history`);
  revalidatePath(`/decisions/${decision.id}/report`);
  revalidatePath(`/workspaces/${decision.workspace_id}`);

  return {
    success: 'Evidence added successfully.',
    actionId: inserted.id,
  };
}

export async function updateEvidenceAction(
  _prevState: EvidenceActionState | undefined,
  formData: FormData
): Promise<EvidenceActionState> {
  await requireUser();

  const evidenceId = Number(formData.get('evidenceId'));
  const decisionId = Number(formData.get('decisionId'));

  if (!Number.isInteger(evidenceId) || evidenceId <= 0) {
    return { error: 'Invalid evidence ID.' };
  }
  if (!Number.isInteger(decisionId) || decisionId <= 0) {
    return { error: 'Invalid decision ID.' };
  }

  const parsed = validateEvidenceInputs(
    String(formData.get('title') ?? ''),
    String(formData.get('description') ?? ''),
    formData.getAll('sourceUrls').map((v) => String(v))
  );

  if ('error' in parsed) {
    return { error: parsed.error };
  }

  const supabase = await createClient();

  const { data: updated, error: updateErr } = await supabase
    .from('evidence')
    .update({
      title: parsed.title,
      description: parsed.description,
      source_urls: parsed.sourceUrls,
    })
    .eq('id', evidenceId)
    .eq('decision_id', decisionId)
    .select('id, workspace_id')
    .maybeSingle();

  if (updateErr) {
    return { error: mapEvidenceDbError(updateErr, 'Could not update evidence.') };
  }
  if (!updated) {
    return { error: 'Evidence not found or you do not have permission to edit it.' };
  }

  revalidatePath(`/decisions/${decisionId}`);
  revalidatePath(`/decisions/${decisionId}/history`);
  revalidatePath(`/decisions/${decisionId}/report`);
  revalidatePath(`/workspaces/${updated.workspace_id}`);

  return {
    success: 'Evidence updated successfully.',
    actionId: updated.id,
  };
}

export async function deleteEvidenceAction(
  _prevState: EvidenceActionState | undefined,
  formData: FormData
): Promise<EvidenceActionState> {
  await requireUser();

  const evidenceId = Number(formData.get('evidenceId'));
  const decisionId = Number(formData.get('decisionId'));

  if (!Number.isInteger(evidenceId) || evidenceId <= 0) {
    return { error: 'Invalid evidence ID.' };
  }
  if (!Number.isInteger(decisionId) || decisionId <= 0) {
    return { error: 'Invalid decision ID.' };
  }

  const supabase = await createClient();

  const { data: deleted, error: deleteErr } = await supabase
    .from('evidence')
    .delete()
    .eq('id', evidenceId)
    .eq('decision_id', decisionId)
    .select('id, workspace_id')
    .maybeSingle();

  if (deleteErr) {
    return { error: deleteErr.message };
  }
  if (!deleted) {
    return { error: 'Evidence not found or you do not have permission to delete it.' };
  }

  revalidatePath(`/decisions/${decisionId}`);
  revalidatePath(`/decisions/${decisionId}/history`);
  revalidatePath(`/decisions/${decisionId}/report`);
  revalidatePath(`/workspaces/${deleted.workspace_id}`);

  return {
    success: 'Evidence deleted successfully.',
    actionId: deleted.id,
  };
}
