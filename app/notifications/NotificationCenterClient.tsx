'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  deleteNotificationAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
  syncMyDeadlineRemindersAction,
} from '@/app/actions/notifications';
import { Badge } from '@/app/components/Badge';
import Button from '@/app/components/Button';
import NotificationPreferencesCard from '@/app/components/NotificationPreferencesCard';
import {
  countUnreadNotifications,
  filterNotifications,
  formatNotificationTimestamp,
  NOTIFICATION_FILTER_TABS,
  NOTIFICATION_TYPE_META,
  sanitizeNotificationTargetPath,
} from '@/app/lib/notifications';
import type {
  NotificationFilter,
  NotificationItem,
  NotificationPreferences,
} from '@/app/lib/types';

interface Props {
  initialNotifications: NotificationItem[];
  initialPreferences: NotificationPreferences;
  loadError: string | null;
  preferencesError: string | null;
}

export default function NotificationCenterClient({
  initialNotifications,
  initialPreferences,
  loadError,
  preferencesError,
}: Props) {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<'inbox' | 'preferences'>('inbox');
  const [activeFilter, setActiveFilter] = useState<NotificationFilter>('all');
  const [notifications, setNotifications] =
    useState<NotificationItem[]>(initialNotifications);
  const [prevInitialNotifications, setPrevInitialNotifications] =
    useState<NotificationItem[]>(initialNotifications);
  if (prevInitialNotifications !== initialNotifications) {
    setPrevInitialNotifications(initialNotifications);
    setNotifications(initialNotifications);
  }
  const [busyId, setBusyId] = useState<number | null>(null);
  const [bulkPending, setBulkPending] = useState(false);
  const [syncPending, setSyncPending] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [, startTransition] = useTransition();

  const unreadCount = useMemo(
    () => countUnreadNotifications(notifications),
    [notifications]
  );

  const filteredNotifications = useMemo(
    () => filterNotifications(notifications, activeFilter),
    [notifications, activeFilter]
  );

  async function handleToggleRead(item: NotificationItem, markAsRead: boolean) {
    if (busyId !== null || bulkPending) return;
    setBusyId(item.id);
    setFeedback(null);

    const prevReadAt = item.read_at;
    const optimisticReadAt = markAsRead ? new Date().toISOString() : null;
    setNotifications((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, read_at: optimisticReadAt } : n))
    );

    const result = await markNotificationReadAction(item.id, markAsRead);
    if (!result.ok) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read_at: prevReadAt } : n))
      );
      setFeedback({
        type: 'error',
        message: result.error ?? 'Could not update notification status.',
      });
    } else {
      setFeedback({
        type: 'success',
        message: result.success ?? (markAsRead ? 'Marked as read.' : 'Marked as unread.'),
      });
      startTransition(() => {
        router.refresh();
      });
    }

    setBusyId(null);
  }

  async function handleOpenNotification(item: NotificationItem) {
    if (busyId !== null || bulkPending) return;
    const safeTarget = sanitizeNotificationTargetPath(
      item.target_path,
      '/notifications'
    );

    if (item.read_at === null) {
      setBusyId(item.id);
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === item.id ? { ...n, read_at: new Date().toISOString() } : n
        )
      );
      const result = await markNotificationReadAction(item.id, true);
      setBusyId(null);
      if (!result.ok) {
        setFeedback({
          type: 'error',
          message: result.error ?? 'Could not mark notification as read.',
        });
      }
    }

    router.push(safeTarget);
  }

  async function handleMarkAllRead() {
    if (bulkPending || unreadCount === 0) return;
    setBulkPending(true);
    setFeedback(null);

    const previous = notifications;
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) => (n.read_at === null ? { ...n, read_at: nowIso } : n))
    );

    const result = await markAllNotificationsReadAction();
    if (!result.ok) {
      setNotifications(previous);
      setFeedback({
        type: 'error',
        message: result.error ?? 'Could not mark all notifications as read.',
      });
    } else {
      setFeedback({
        type: 'success',
        message: result.success ?? 'All notifications marked as read.',
      });
      startTransition(() => {
        router.refresh();
      });
    }

    setBulkPending(false);
  }

  async function handleDismiss(item: NotificationItem) {
    if (busyId !== null || bulkPending) return;
    setBusyId(item.id);
    setFeedback(null);

    const previous = notifications;
    setNotifications((prev) => prev.filter((n) => n.id !== item.id));

    const result = await deleteNotificationAction(item.id);
    if (!result.ok) {
      setNotifications(previous);
      setFeedback({
        type: 'error',
        message: result.error ?? 'Could not dismiss notification.',
      });
    } else {
      setFeedback({
        type: 'success',
        message: result.success ?? 'Notification dismissed.',
      });
      startTransition(() => {
        router.refresh();
      });
    }

    setBusyId(null);
  }

  async function handleRefreshReminders() {
    if (syncPending) return;
    setSyncPending(true);
    setFeedback(null);

    const result = await syncMyDeadlineRemindersAction();
    if (!result.ok) {
      setFeedback({
        type: 'error',
        message: result.error ?? 'Could not refresh reminders.',
      });
    } else {
      const added = result.insertedCount ?? 0;
      setFeedback({
        type: 'success',
        message:
          added > 0
            ? `Added ${added} new reminder${added === 1 ? '' : 's'}.`
            : 'Reminders are up to date.',
      });
      startTransition(() => {
        router.refresh();
      });
    }

    setSyncPending(false);
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-4xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-gray-900">Notification Center</h1>
            {unreadCount > 0 && (
              <Badge label={`${unreadCount} unread`} color="indigo" />
            )}
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Stay updated on workspace invitations, decisions, voting deadlines, and assigned tasks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={viewMode === 'inbox' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setViewMode('inbox')}
          >
            🔔 Inbox ({notifications.length})
          </Button>
          <Button
            type="button"
            variant={viewMode === 'preferences' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setViewMode('preferences')}
          >
            ⚙️ Preferences
          </Button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900"
        >
          {loadError}
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-xs sm:text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {viewMode === 'preferences' ? (
        <NotificationPreferencesCard
          preferences={initialPreferences}
          loadError={preferencesError}
        />
      ) : (
        <div className="space-y-4">
          {/* Toolbar: Filter Tabs + Bulk Actions */}
          <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {NOTIFICATION_FILTER_TABS.map((tab) => {
                const count = filterNotifications(notifications, tab.value).length;
                const isActive = activeFilter === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveFilter(tab.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600 text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'
                    }`}
                  >
                    {tab.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={syncPending}
                onClick={handleRefreshReminders}
              >
                {syncPending ? 'Checking reminders…' : '🔄 Refresh Reminders'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={bulkPending || unreadCount === 0}
                onClick={handleMarkAllRead}
              >
                {bulkPending ? 'Marking all read…' : '✓ Mark All Read'}
              </Button>
            </div>
          </div>

          {/* Notification List */}
          {filteredNotifications.length === 0 ? (
            <div className="bg-white border border-dashed border-gray-200 rounded-xl p-10 text-center space-y-2">
              <p className="text-sm font-medium text-gray-700">
                {notifications.length === 0
                  ? 'You are all caught up — no notifications yet.'
                  : 'No notifications match this filter.'}
              </p>
              <p className="text-xs text-gray-400">
                {notifications.length === 0
                  ? 'Invitations, new decisions, voting deadlines, finalizations, and task alerts will appear here.'
                  : 'Try switching back to All to inspect earlier updates.'}
              </p>
              {activeFilter !== 'all' && notifications.length > 0 && (
                <div className="pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveFilter('all')}
                  >
                    Show All Notifications
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <ul className="space-y-2.5">
              {filteredNotifications.map((item) => {
                const meta = NOTIFICATION_TYPE_META[item.notification_type];
                const isUnread = item.read_at === null;
                const isBusy = busyId === item.id;

                return (
                  <li
                    key={item.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      isUnread
                        ? 'bg-indigo-50/40 border-indigo-200'
                        : 'bg-white border-gray-200'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleOpenNotification(item)}
                        className="flex items-start gap-3 text-left flex-1 min-w-0 cursor-pointer group disabled:opacity-60"
                      >
                        <span className="text-lg shrink-0 mt-0.5" aria-hidden="true">
                          {meta.icon}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {isUnread && (
                              <span
                                aria-label="Unread notification"
                                className="w-2 h-2 rounded-full bg-indigo-600 shrink-0"
                              />
                            )}
                            <Badge label={meta.label} color={meta.color} />
                            <span
                              className={`text-xs font-medium ${
                                isUnread ? 'text-indigo-700' : 'text-gray-400'
                              }`}
                            >
                              {isUnread ? 'Unread' : 'Read'}
                            </span>
                            <span className="text-xs text-gray-400">
                              • {formatNotificationTimestamp(item.created_at)}
                            </span>
                          </div>

                          <p
                            className={`text-sm break-words group-hover:text-indigo-700 transition-colors ${
                              isUnread
                                ? 'font-semibold text-gray-900'
                                : 'font-medium text-gray-800'
                            }`}
                          >
                            {item.title}
                          </p>

                          {item.body && (
                            <p className="text-xs sm:text-sm text-gray-600 break-words leading-relaxed">
                              {item.body}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleOpenNotification(item)}
                        >
                          Open →
                        </Button>
                        <Button
                          type="button"
                          variant={isUnread ? 'secondary' : 'ghost'}
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleToggleRead(item, isUnread)}
                        >
                          {isUnread ? 'Mark read' : 'Mark unread'}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleDismiss(item)}
                        >
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
