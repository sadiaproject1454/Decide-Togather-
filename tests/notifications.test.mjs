import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDefaultNotificationPreferences,
  countUnreadNotifications,
  filterNotifications,
  formatNotificationBadgeCount,
  NOTIFICATION_FILTER_TABS,
  normalizeNotificationType,
  normalizeReminderLeadHours,
  sanitizeNotificationTargetPath,
} from '../app/lib/notifications.ts';

function makeNotification(id, type, readAt = null, targetPath = '/decisions/10') {
  return {
    id,
    recipient_id: 'user-1',
    workspace_id: 1,
    decision_id: 10,
    action_item_id: null,
    invitation_id: null,
    actor_id: 'user-2',
    notification_type: type,
    title: `Notification ${id}`,
    body: 'Details',
    target_path: targetPath,
    metadata: {},
    read_at: readAt,
    created_at: '2026-12-23T10:00:00.000Z',
  };
}

test('normalizes notification types and reminder lead hours safely', () => {
  assert.equal(normalizeNotificationType('task_overdue'), 'task_overdue');
  assert.equal(normalizeNotificationType('unknown_type'), 'decision_created');

  assert.equal(normalizeReminderLeadHours(12), 12);
  assert.equal(normalizeReminderLeadHours('48'), 48);
  assert.equal(normalizeReminderLeadHours(999), 24);
  assert.equal(normalizeReminderLeadHours(null), 24);
});

test('sanitizes target_path strictly against open redirects and auth loops', () => {
  assert.equal(
    sanitizeNotificationTargetPath('/tasks?workspace=3&deadline=overdue'),
    '/tasks?workspace=3&deadline=overdue'
  );
  assert.equal(sanitizeNotificationTargetPath('/decisions/42'), '/decisions/42');
  assert.equal(sanitizeNotificationTargetPath('/workspaces'), '/workspaces');

  assert.equal(
    sanitizeNotificationTargetPath('https://evil.example/phish'),
    '/notifications'
  );
  assert.equal(sanitizeNotificationTargetPath('//evil.example/phish'), '/notifications');
  assert.equal(sanitizeNotificationTargetPath('/\\evil'), '/notifications');
  assert.equal(sanitizeNotificationTargetPath('/login?next=/dashboard'), '/notifications');
  assert.equal(sanitizeNotificationTargetPath('/auth/callback'), '/notifications');
  assert.equal(sanitizeNotificationTargetPath(''), '/notifications');
});

test('formats unread badge counts cleanly with 99+ cap', () => {
  assert.equal(formatNotificationBadgeCount(0), null);
  assert.equal(formatNotificationBadgeCount(-3), null);
  assert.equal(formatNotificationBadgeCount(7), '7');
  assert.equal(formatNotificationBadgeCount(99), '99');
  assert.equal(formatNotificationBadgeCount(100), '99+');
  assert.equal(formatNotificationBadgeCount(250), '99+');
});

test('filters notifications by category and counts unread items accurately', () => {
  const items = [
    makeNotification(1, 'workspace_invitation', null, '/workspaces'),
    makeNotification(2, 'decision_created', '2026-12-23T11:00:00.000Z'),
    makeNotification(3, 'voting_deadline_reminder', null),
    makeNotification(4, 'decision_finalized', '2026-12-23T12:00:00.000Z'),
    makeNotification(5, 'action_item_assigned', null, '/tasks?workspace=1'),
    makeNotification(6, 'task_overdue', null, '/tasks?workspace=1&deadline=overdue'),
  ];

  assert.deepEqual(
    NOTIFICATION_FILTER_TABS.map((tab) => tab.value),
    ['all', 'unread', 'read', 'invitations', 'decisions', 'tasks']
  );

  assert.equal(countUnreadNotifications(items), 4);
  assert.equal(filterNotifications(items, 'all').length, 6);
  assert.deepEqual(
    filterNotifications(items, 'unread').map((n) => n.id),
    [1, 3, 5, 6]
  );
  assert.deepEqual(
    filterNotifications(items, 'read').map((n) => n.id),
    [2, 4]
  );
  assert.deepEqual(
    filterNotifications(items, 'invitations').map((n) => n.id),
    [1]
  );
  assert.deepEqual(
    filterNotifications(items, 'decisions').map((n) => n.id),
    [2, 3, 4]
  );
  assert.deepEqual(
    filterNotifications(items, 'tasks').map((n) => n.id),
    [5, 6]
  );

  assert.equal(filterNotifications([], 'read').length, 0);
  assert.equal(filterNotifications([], 'unread').length, 0);
});

test('builds safe default notification preferences', () => {
  const prefs = buildDefaultNotificationPreferences(
    'user-123',
    '2026-12-23T00:00:00.000Z'
  );
  assert.equal(prefs.user_id, 'user-123');
  assert.equal(prefs.in_app_invitations, true);
  assert.equal(prefs.in_app_new_decisions, true);
  assert.equal(prefs.in_app_voting_reminders, true);
  assert.equal(prefs.in_app_task_assignments, true);
  assert.equal(prefs.in_app_task_reminders, true);
  assert.equal(prefs.in_app_decision_finalizations, true);
  assert.equal(prefs.reminder_lead_hours, 24);
});
