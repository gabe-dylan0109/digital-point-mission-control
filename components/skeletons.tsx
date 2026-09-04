/**
 * Brutalist dark-glass loading shells. Used by route `loading.tsx` files and
 * by `next/dynamic` fallbacks so a click never lands on a dead screen.
 *
 * Tokens match the dashboard: bgApp / bgPanel / zinc-800 rims, pulse only.
 * Light-mode variants keep the same geometry when `html` is not `.dark`.
 */

function Pulse({ className }: { className: string }) {
  return (
    <div
      className={`animate-pulse rounded-xl border border-zinc-200/80 bg-zinc-200/70 dark:border-white/5 dark:bg-zinc-900/70 ${className}`}
    />
  );
}

export function ModuleSkeleton({
  variant = 'board',
}: {
  variant?: 'board' | 'vault' | 'table' | 'calendar' | 'messages' | 'pane';
}) {
  if (variant === 'messages') {
    return (
      <div className="flex h-full min-h-[28rem] flex-1 bg-bgOffWhite dark:bg-bgApp" role="status" aria-live="polite" aria-label="Loading">
        <div className="flex w-72 shrink-0 flex-col gap-2 border-r border-zinc-200 p-4 dark:border-zinc-800">
          <Pulse className="h-9 w-full" />
          <Pulse className="h-14 w-full" />
          <Pulse className="h-14 w-full" />
          <Pulse className="h-14 w-full" />
          <Pulse className="h-14 w-full" />
        </div>
        <div className="flex flex-1 flex-col gap-3 p-6">
          <Pulse className="h-12 w-2/3" />
          <div className="mt-auto space-y-3">
            <Pulse className="ml-auto h-16 w-1/2" />
            <Pulse className="h-16 w-3/5" />
            <Pulse className="h-12 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'calendar') {
    return (
      <div className="flex flex-1 flex-col gap-4 bg-bgOffWhite p-6 dark:bg-bgApp" role="status" aria-live="polite" aria-label="Loading">
        <Pulse className="h-10 w-64" />
        <div className="grid grid-cols-7 gap-2">
          {Array.from({ length: 35 }, (_, i) => (
            <Pulse key={i} className="h-24 w-full rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (variant === 'vault') {
    return (
      <div className="flex flex-1 flex-col gap-6 bg-bgOffWhite p-8 dark:bg-bgApp" role="status" aria-live="polite" aria-label="Loading">
        <div className="flex items-center gap-3">
          <Pulse className="h-10 w-10 rounded-lg" />
          <div className="space-y-2">
            <Pulse className="h-8 w-56" />
            <Pulse className="h-3 w-72" />
          </div>
        </div>
        <div className="flex gap-2 border-b border-zinc-200 pb-2 dark:border-zinc-800">
          <Pulse className="h-8 w-36" />
          <Pulse className="h-8 w-40" />
          <Pulse className="h-8 w-32" />
          <Pulse className="h-8 w-28" />
        </div>
        <Pulse className="h-16 w-80" />
        <Pulse className="h-64 w-full" />
        <Pulse className="h-48 w-full" />
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div className="flex flex-1 flex-col gap-4 bg-bgOffWhite p-6 dark:bg-bgApp" role="status" aria-live="polite" aria-label="Loading">
        <Pulse className="h-9 w-52" />
        <Pulse className="h-12 w-full" />
        <Pulse className="h-14 w-full" />
        <Pulse className="h-14 w-full" />
        <Pulse className="h-14 w-full" />
        <Pulse className="h-14 w-full" />
        <Pulse className="h-14 w-full" />
      </div>
    );
  }

  if (variant === 'pane') {
    return (
      <div className="flex flex-1 flex-col gap-4 bg-bgOffWhite p-6 dark:bg-bgApp" role="status" aria-live="polite" aria-label="Loading">
        <Pulse className="h-8 w-48" />
        <div className="grid grid-cols-3 gap-3">
          <Pulse className="h-24 w-full" />
          <Pulse className="h-24 w-full" />
          <Pulse className="h-24 w-full" />
        </div>
        <Pulse className="h-72 w-full" />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-5 bg-bgOffWhite p-6 dark:bg-bgApp" role="status" aria-live="polite" aria-label="Loading">
      <div className="flex items-center justify-between gap-4">
        <Pulse className="h-9 w-56" />
        <Pulse className="h-9 w-40" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Pulse className="h-20 w-full" />
        <Pulse className="h-20 w-full" />
        <Pulse className="h-20 w-full" />
        <Pulse className="h-20 w-full" />
      </div>
      <div className="grid flex-1 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Pulse className="min-h-[22rem] w-full" />
        <Pulse className="min-h-[22rem] w-full" />
        <Pulse className="min-h-[22rem] w-full" />
        <Pulse className="min-h-[22rem] w-full" />
      </div>
    </div>
  );
}

export function VaultPanelSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-live="polite" aria-label="Loading">
      <Pulse className="h-10 w-48" />
      <Pulse className="h-40 w-full" />
    </div>
  );
}
