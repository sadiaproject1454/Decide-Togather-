export default function WorkspaceDashboardSkeleton() {
  return (
    <div
      className="p-4 sm:p-6 md:p-8 max-w-5xl mx-auto animate-pulse space-y-6"
      aria-label="Loading workspace analytics dashboard"
    >
      <div className="h-4 w-48 bg-gray-200 rounded" />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gray-200" />
          <div className="space-y-2">
            <div className="h-6 w-52 bg-gray-200 rounded" />
            <div className="h-3.5 w-72 bg-gray-100 rounded" />
          </div>
        </div>
        <div className="h-9 w-36 bg-gray-200 rounded-lg" />
      </div>

      {/* Overview KPI Cards Skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white border border-gray-200 rounded-xl p-4 space-y-2"
          >
            <div className="h-3 w-24 bg-gray-200 rounded" />
            <div className="h-7 w-14 bg-gray-200 rounded" />
            <div className="h-3 w-36 bg-gray-100 rounded" />
          </div>
        ))}
      </div>

      {/* Visualizations Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white border border-gray-200 rounded-xl p-5 space-y-3"
          >
            <div className="h-4 w-40 bg-gray-200 rounded" />
            <div className="h-24 w-full bg-gray-100 rounded-lg" />
            <div className="h-3 w-48 bg-gray-100 rounded" />
          </div>
        ))}
      </div>

      {/* Decisions & Members Grid Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white border border-gray-200 rounded-xl p-5 h-32"
            />
          ))}
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-5 h-64" />
      </div>
    </div>
  );
}
