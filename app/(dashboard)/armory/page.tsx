'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useDashboard } from '../../../components/dashboard-context';
import { ModuleSkeleton } from '../../../components/skeletons';

const Armory = dynamic(() => import('../../../components/Armory'), {
  loading: () => <ModuleSkeleton variant="table" />,
});

export default function ArmoryPage() {
  const { dark, currentUser } = useDashboard();

  return (
    <Suspense fallback={<ModuleSkeleton variant="table" />}>
      <Armory dark={dark} currentUser={currentUser} />
    </Suspense>
  );
}
