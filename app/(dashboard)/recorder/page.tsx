'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useDashboard } from '../../../components/dashboard-context';
import { ModuleSkeleton } from '../../../components/skeletons';

const OperationsLog = dynamic(() => import('../../../components/OperationsLog'), {
  loading: () => <ModuleSkeleton variant="table" />,
});

export default function RecorderPage() {
  const { currentUser, dark } = useDashboard();

  return (
    <Suspense fallback={<ModuleSkeleton variant="table" />}>
      <OperationsLog currentUser={currentUser} dark={dark} />
    </Suspense>
  );
}
