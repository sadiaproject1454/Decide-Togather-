'use client';

import { useActionState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { signupAction } from '@/app/actions/auth';
import Button from '@/app/components/Button';
import { DEFAULT_AUTH_REDIRECT, getSafeRedirectPath } from '@/app/lib/redirect';

export default function SignupForm() {
  const searchParams = useSearchParams();
  const nextPath = getSafeRedirectPath(searchParams.get('next'), DEFAULT_AUTH_REDIRECT);
  const [state, formAction, pending] = useActionState(signupAction, undefined);

  return (
    <>
      <form action={formAction} className="space-y-5">
        <input type="hidden" name="next" value={nextPath} />

        {state?.error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">
            {state.error}
          </div>
        )}

        <div>
          <label htmlFor="fullName" className="block text-sm font-medium text-gray-700 mb-1.5">
            Full name
          </label>
          <input
            id="fullName"
            name="fullName"
            type="text"
            required
            autoComplete="name"
            placeholder="Alice Johnson"
            className="w-full px-3.5 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
          />
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1.5">
            Work email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@company.com"
            className="w-full px-3.5 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1.5">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            className="w-full px-3.5 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
          />
        </div>

        <Button type="submit" fullWidth disabled={pending}>
          {pending ? 'Creating account…' : 'Create free account'}
        </Button>
      </form>

      <p className="mt-4 text-center text-xs text-gray-400">
        By signing up you agree to our{' '}
        <Link href="#" className="underline">Terms of Service</Link>{' '}
        and{' '}
        <Link href="#" className="underline">Privacy Policy</Link>.
      </p>
    </>
  );
}
