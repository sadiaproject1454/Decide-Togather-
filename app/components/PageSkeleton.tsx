interface PageSkeletonProps {
  variant?: 'dashboard' | 'list' | 'detail' | 'form';
  label?: string;
}

export default function PageSkeleton({
  variant = 'list',
  label = 'Loading page content',
}: PageSkeletonProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="p-4 sm:p-6 md:p-8 max-w-5xl mx-auto animate-pulse space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-48 bg-gray-200 rounded" />
          <div className="h-4 w-72 max-w-full bg-gray-100 rounded" />
        </div>
        <div className="h-9 w-36 bg-gray-200 rounded-lg" />
      </div>

      {variant === 'dashboard' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white border border-gray-200 rounded-xl p-5 space-y-2"
            >
              <div className="h-3.5 w-24 bg-gray-200 rounded" />
              <div className="h-7 w-14 bg-gray-200 rounded" />
            </div>
          ))}
        </div>
      )}

      {variant === 'form' ? (
        <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
          <div className="h-5 w-40 bg-gray-200 rounded" />
          <div className="h-10 w-full bg-gray-100 rounded-lg" />
          <div className="h-24 w-full bg-gray-100 rounded-lg" />
          <div className="h-10 w-36 bg-gray-200 rounded-lg ml-auto" />
        </div>
      ) : variant === 'detail' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 space-y-4">
            <div className="bg-white border border-gray-200 rounded-xl p-6 h-44" />
            <div className="bg-white border border-gray-200 rounded-xl p-6 h-56" />
          </div>
          <div className="space-y-4">
            <div className="bg-white border border-gray-200 rounded-xl p-5 h-48" />
            <div className="bg-white border border-gray-200 rounded-xl p-5 h-40" />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white border border-gray-200 rounded-xl p-5 space-y-3"
            >
              <div className="h-4 w-3/4 bg-gray-200 rounded" />
              <div className="h-3 w-full bg-gray-100 rounded" />
              <div className="h-3 w-2/3 bg-gray-100 rounded" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
