import { Suspense } from 'react';
import Link from 'next/link';
import AuthRedirectLink from '@/app/components/AuthRedirectLink';
import Button from '@/app/components/Button';
import VerifyEmailNotice from './VerifyEmailNotice';

export default function VerifyEmailPage() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link href="/" className="inline-flex items-center gap-2 font-bold text-gray-900 text-xl">
          <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center">
            <span className="text-white font-bold">D</span>
          </div>
          Decide Together
        </Link>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 shadow-sm rounded-2xl border border-gray-200 sm:px-10 text-center">
          <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center text-2xl mx-auto mb-4">
            ✉️
          </div>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Check your email</h1>
          <Suspense fallback={<p className="text-sm text-gray-500 mb-6">We sent a confirmation link to your email address.</p>}>
            <VerifyEmailNotice />
          </Suspense>
          <div className="space-y-3">
            <Suspense
              fallback={
                <Button href="/login" fullWidth>
                  Go to Login
                </Button>
              }
            >
              <AuthRedirectLink
                basePath="/login"
                className="inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-150 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm px-4 py-2 text-sm w-full"
              >
                Go to Login
              </AuthRedirectLink>
            </Suspense>
            <Button href="/" variant="ghost" fullWidth>
              Back to Home
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
