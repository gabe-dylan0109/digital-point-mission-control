'use client';

import { useEffect } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

export default function FinanceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[finance] module error boundary:', error);
  }, [error]);

  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-zinc-950/70 p-8 text-center shadow-2xl shadow-black/50 backdrop-blur-xl">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-500/20 bg-rose-500/10 shadow-lg shadow-rose-900/30">
          <ShieldAlert size={26} className="text-rose-400" />
        </div>
        <h2 className="text-lg font-bold tracking-tight text-zinc-100">
          Secure Uplink Failed: Retrying...
        </h2>
        <p className="mt-2 text-sm text-zinc-400">
          The Financial Ledger module encountered an isolated fault. Mission Control remains online.
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-5 py-2.5 text-sm font-semibold text-zinc-100 shadow-lg shadow-black/30 transition-colors hover:border-white/20 hover:bg-white/10"
        >
          <RefreshCw size={15} />
          Retry Secure Uplink
        </button>
      </div>
    </div>
  );
}
