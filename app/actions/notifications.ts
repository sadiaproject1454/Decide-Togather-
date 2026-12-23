'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/app/lib/supabase/server';
import { requireUser } from '@/app/lib/auth';
import { normalizeReminderLeadHours } from '@/app/lib/notifications';
import type { NotificationPreferences } from '@/app/lib/types';

export interface NotificationActionResult {
  ok?: boolean;
  error?: string;
  success?: string;
  updatedCount?: number;
  insertedCount?: number;
}

export interface NotificationPreferencesActionState {
  error?: string;
  success?: string;
  preferences?: NotificationPreferences;
}

function mapNotificationDbError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  fallback: string
): string {
  const code = error?.code ?? '';
  const msg = error?.message ?? '';

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('relation "public.notifications" does not exist') ||
    msg.includes('relation "public.notification_preferences" does not exist')
  ) {
    return 'Database migration 20261223000001_notifications_and_reminders.sql must be applied in Supabase before managing notifications.';
  }
  if (code === '42501') {
    return 'You do not have permission to modify this notification.';
  }
  return fallback;
}

function revalidateNotificationPaths() {
  revalidatePath('/', 'layout');
  revalidatePath('/notifications');
  revalidatePath('/profile');
  revalidatePath('/dashboard');
}

export async function markNotificationReadAction(
  notificationId: number,
  markAsRead = true
): Promise<NotificationActionResult> {
  const user = await requireUser();

  if (!Number.isSafeInteger(notificationId) || notificationId <= 0) {
    return { error: 'Invalid notification ID.' };
  }

  const supabase = await createClient();
  const nextReadAt = markAsRead ? new Date().toISOString() : null;

  const { data, error } = await supabase
    .from('notifications')
    .update({ read_at: nextReadAt })
    .eq('id', notificationId)
    .eq('recipient_id', user.id)
    .select('id, read_at')
    .maybeSingle();

  if (error) {
    return {
      error: mapNotificationDbError(
        error,
        'Could not update notification status. Please try again.'
      ),
    };
  }

  if (!data) {
    return { error: 'Notification not found or you no longer have access.' };
  }

  revalidateNotificationPaths();
  return {
    ok: true,
    success: markAsRead ? 'Marked as read.' : 'Marked as unread.',
  };
}

export async function markAllNotificationsReadAction(): Promise<NotificationActionResult> {
  await requireUser();
  const supabase = await createClient();

  const { data, error } = await supabase.rpc('mark_all_notifications_read');

  if (error) {
    return {
      error: mapNotificationDbError(
        error,
        'Could not mark all notifications as read right now.'
      ),
    };
  }

  const updatedCount = typeof data === 'number' && data >= 0 ? data : 0;
  revalidateNotificationPaths();

  return {
    ok: true,
    updatedCount,
    success:
      updatedCount === 0
        ? 'All notifications are already read.'
        : `Marked ${updatedCount} notification${updatedCount === 1 ? '' : 's'} as read.`,
  };
}

export async function deleteNotificationAction(
  notificationId: number
): Promise<NotificationActionResult> {
  const user = await requireUser();

  if (!Number.isSafeInteger(notificationId) || notificationId <= 0) {
    return { error: 'Invalid notification ID.' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('id', notificationId)
    .eq('recipient_id', user.id);

  if (error) {
    return {
      error: mapNotificationDbError(
        error,
        'Could not dismiss this notification right now.'
      ),
    };
  }

  revalidateNotificationPaths();
  return { ok: true, success: 'Notification dismissed.' };
}

export async function syncMyDeadlineRemindersAction(): Promise<NotificationActionResult> {
  await requireUser();
  const supabase = await createClient();

  const { data, error } = await supabase.rpc('sync_my_deadline_reminders');

  if (error) {
    return {
      error: mapNotificationDbError(
        error,
        'Could not refresh reminders right now.'
      ),
    };
  }

  const insertedCount = typeof data === 'number' && data > 0 ? data : 0;
  if (insertedCount > 0) {
    revalidateNotificationPaths();
  }

  return {
    ok: true,
    insertedCount,
  };
}

export async function updateNotificationPreferencesAction(
  _prevState: NotificationPreferencesActionState | undefined,
  formData: FormData
): Promise<NotificationPreferencesActionState> {
  const user = await requireUser();
  const supabase = await createClient();

  const inAppInvitations = formData.get('in_app_invitations') === 'on';
  const inAppNewDecisions = formData.get('in_app_new_decisions') === 'on';
  const inAppVotingReminders = formData.get('in_app_voting_reminders') === 'on';
  const inAppTaskAssignments = formData.get('in_app_task_assignments') === 'on';
  const inAppTaskReminders = formData.get('in_app_task_reminders') === 'on';
  const inAppDecisionFinalizations =
    formData.get('in_app_decision_finalizations') === 'on';
  const reminderLeadHours = normalizeReminderLeadHours(
    formData.get('reminder_lead_hours')
  );

  const prefPayload = {
    in_app_invitations: inAppInvitations,
    in_app_new_decisions: inAppNewDecisions,
    in_app_voting_reminders: inAppVotingReminders,
    in_app_task_assignments: inAppTaskAssignments,
    in_app_task_reminders: inAppTaskReminders,
    in_app_decision_finalizations: inAppDecisionFinalizations,
    reminder_lead_hours: reminderLeadHours,
  };

  // Update existing row first (respecting column-level UPDATE grant which omits user_id);
  // fall back to INSERT if no preference row exists yet for this user.
  const { data: existing } = await supabase
    .from('notification_preferences')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();

  let data;
  let error;

  if (existing) {
    const res = await supabase
      .from('notification_preferences')
      .update(prefPayload)
      .eq('user_id', user.id)
      .select('*')
      .single();
    data = res.data;
    error = res.error;
  } else {
    const insertRes = await supabase
      .from('notification_preferences')
      .insert({ user_id: user.id, ...prefPayload })
      .select('*')
      .single();

    if (insertRes.error?.code === '23505') {
      const retryRes = await supabase
        .from('notification_preferences')
        .update(prefPayload)
        .eq('user_id', user.id)
        .select('*')
        .single();
      data = retryRes.data;
      error = retryRes.error;
    } else {
      data = insertRes.data;
      error = insertRes.error;
    }
  }

  if (error || !data) {
    return {
      error: mapNotificationDbError(
        error,
        'Could not save notification preferences right now.'
      ),
    };
  }

  revalidatePath('/profile');
  revalidatePath('/notifications');

  return {
    success: 'Notification preferences saved.',
    preferences: {
      user_id: data.user_id,
      in_app_invitations: data.in_app_invitations,
      in_app_new_decisions: data.in_app_new_decisions,
      in_app_voting_reminders: data.in_app_voting_reminders,
      in_app_task_assignments: data.in_app_task_assignments,
      in_app_task_reminders: data.in_app_task_reminders,
      in_app_decision_finalizations: data.in_app_decision_finalizations,
      reminder_lead_hours: normalizeReminderLeadHours(data.reminder_lead_hours),
      created_at: data.created_at,
      updated_at: data.updated_at,
    },
  };
}
