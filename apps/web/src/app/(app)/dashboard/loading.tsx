import { Skeleton } from '@/components/ui/skeleton';

/** Dashboard skeleton: mirrors the header, four KPI tiles, chart row and tables to avoid layout shift. */
export default function DashboardLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-44" />
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-28" />
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-44 rounded-lg" />
          ))}
        </div>
        <div className="grid gap-3 lg:grid-cols-12">
          <Skeleton className="h-88 rounded-lg lg:col-span-8" />
          <Skeleton className="h-88 rounded-lg lg:col-span-4" />
          <Skeleton className="h-80 rounded-lg lg:col-span-8" />
          <Skeleton className="h-80 rounded-lg lg:col-span-4" />
          <Skeleton className="h-64 rounded-lg lg:col-span-7" />
          <Skeleton className="h-64 rounded-lg lg:col-span-5" />
          <Skeleton className="h-64 rounded-lg lg:col-span-12" />
        </div>
      </div>
    </div>
  );
}
