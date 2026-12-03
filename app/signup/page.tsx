import { Suspense } from 'react';
import Link from 'next/link';
import AuthRedirectLink from '@/app/components/AuthRedirectLink';
import SignupForm from './SignupForm';

export default function SignupPage() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link href="/" className="inline-flex items-center gap-2 font-bold text-gray-900 text-xl">
          <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center">
            <span className="text-white font-bold">D</span>
          </div>
          Decide Together
        </Link>
        <h2 className="mt-6 text-2xl font-bold text-gray-900">Create your account</h2>
        <p className="mt-2 text-sm text-gray-500">
          Already have an account?{' '}
          <Suspense
            fallback={
              <Link href="/login" className="text-indigo-600 font-medium hover:text-indigo-700">
                Log in
              </Link>
            }
          >
            <AuthRedirectLink
              basePath="/login"
              className="text-indigo-600 font-medium hover:text-indigo-700"
            >
              Log in
            </AuthRedirectLink>
          </Suspense>
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10">
          <Suspense fallback={<div className="text-sm text-gray-400 text-center py-6">Loading signup form…</div>}>
            <SignupForm />
          </Suspense>
        </div>

        <div className="mt-6 text-center">
          <div className="flex items-center justify-center gap-6 text-sm text-gray-400">
            <span>✅ Free forever for small teams</span>
            <span>✅ No credit card</span>
          </div>
        </div>
      </div>
    </div>
  );
}
