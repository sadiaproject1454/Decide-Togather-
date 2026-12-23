import React from 'react';
import NotificationReminderSync from '@/app/components/NotificationReminderSync';
import Sidebar from '@/app/components/Sidebar';
import { requireUser } from '@/app/lib/auth';
import { getUnreadNotificationCount, getUserWorkspaces } from '@/app/lib/db';

/**
 * Wraps protected pages with the authenticated sidebar and enforces login.
 */
export default async function AuthenticatedShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const { id, profile } = await requireUser();
  const [workspaces, unreadNotificationCount] = await Promise.all([
    getUserWorkspaces(id),
    getUnreadNotificationCount(id),
  ]);

  return (
    <div className="flex min-h-screen bg-gray-50">
      <NotificationReminderSync userId={id} />
      <Sidebar
        user={profile}
        workspaces={workspaces}
        unreadNotificationCount={unreadNotificationCount}
      />
      <main className="flex-1 overflow-y-auto pt-14 md:pt-0">{children}</main>
    </div>
  );
}
