'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useDashboard } from '../../../components/dashboard-context';
import { ModuleSkeleton } from '../../../components/skeletons';

const FinancialLedger = dynamic(() => import('../../../components/FinancialLedger'), {
  loading: () => <ModuleSkeleton variant="table" />,
});

export default function FinancePage() {
  const { currentUser, dark } = useDashboard();

  return (
    <Suspense fallback={<ModuleSkeleton variant="table" />}>
      <FinancialLedger currentUser={currentUser} dark={dark} />
    </Suspense>
  );
}
