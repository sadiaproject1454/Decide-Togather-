'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { syncMyDeadlineRemindersAction } from '@/app/actions/notifications';

const SYNC_COOLDOWN_MS = 5 * 60 * 1000;

export default function NotificationReminderSync({
  userId,
}: {
  userId: string;
}) {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    const storageKey = `dt_reminder_sync:${userId}`;

    try {
      const lastSync = Number(window.sessionStorage.getItem(storageKey) ?? '0');
      if (Number.isFinite(lastSync) && Date.now() - lastSync < SYNC_COOLDOWN_MS) {
        return;
      }
      window.sessionStorage.setItem(storageKey, String(Date.now()));
    } catch {
      // Ignore storage access errors in restricted browser contexts.
    }

    void syncMyDeadlineRemindersAction().then((result) => {
      if (active && result.ok && (result.insertedCount ?? 0) > 0) {
        router.refresh();
      }
    });

    return () => {
      active = false;
    };
  }, [router, userId]);

  return null;
}
