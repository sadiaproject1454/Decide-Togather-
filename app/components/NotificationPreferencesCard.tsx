'use client';

import { useActionState } from 'react';
import { updateNotificationPreferencesAction } from '@/app/actions/notifications';
import Button from '@/app/components/Button';
import {
  NOTIFICATION_PREFERENCE_TOGGLES,
  REMINDER_LEAD_HOUR_OPTIONS,
} from '@/app/lib/notifications';
import type { NotificationPreferences } from '@/app/lib/types';

interface Props {
  preferences: NotificationPreferences;
  loadError?: string | null;
}

export default function NotificationPreferencesCard({
  preferences,
  loadError = null,
}: Props) {
  const [state, formAction, pending] = useActionState(
    updateNotificationPreferencesAction,
    undefined
  );

  const currentPrefs = state?.preferences ?? preferences;

  return (
    <section
      aria-labelledby="notification-preferences-heading"
      className="bg-white border border-gray-200 rounded-xl p-6 space-y-5"
    >
      <div>
        <h3
          id="notification-preferences-heading"
          className="text-base font-semibold text-gray-900"
        >
          Notification Preferences
        </h3>
        <p className="text-xs text-gray-500 mt-1">
          Choose which workspace updates and deadline reminders appear in your Notification Center.
        </p>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
        >
          {loadError}
        </div>
      )}

      <form
        key={currentPrefs.updated_at}
        action={formAction}
        className="space-y-5"
      >
        {state?.error && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg"
          >
            {state.error}
          </div>
        )}
        {state?.success && (
          <div
            role="status"
            className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-lg"
          >
            ✅ {state.success}
          </div>
        )}

        <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl">
          {NOTIFICATION_PREFERENCE_TOGGLES.map((item) => (
            <label
              key={item.key}
              className="flex items-start justify-between gap-4 p-4 cursor-pointer hover:bg-gray-50/70 transition-colors"
            >
              <div className="space-y-0.5">
                <span className="text-sm font-medium text-gray-900 block">
                  {item.label}
                </span>
                <span className="text-xs text-gray-500 block">
                  {item.description}
                </span>
              </div>
              <input
                type="checkbox"
                name={item.key}
                defaultChecked={currentPrefs[item.key]}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
              />
            </label>
          ))}
        </div>

        <div className="space-y-2">
          <label
            htmlFor="reminder_lead_hours"
            className="block text-sm font-medium text-gray-800"
          >
            Voting deadline reminder lead time
          </label>
          <select
            id="reminder_lead_hours"
            name="reminder_lead_hours"
            defaultValue={String(currentPrefs.reminder_lead_hours)}
            className="w-full sm:w-72 px-3.5 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {REMINDER_LEAD_HOUR_OPTIONS.map((opt) => (
              <option key={opt.value} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-gray-500">
            Determines how early unvoted decision deadline reminders trigger before the deadline.
          </p>
        </div>

        <div className="flex justify-end pt-1">
          <Button type="submit" disabled={pending}>
            {pending ? 'Saving preferences…' : 'Save notification preferences'}
          </Button>
        </div>
      </form>
    </section>
  );
}
