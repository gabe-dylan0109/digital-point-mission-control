'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useDashboard } from '../../../components/dashboard-context';
import { ModuleSkeleton } from '../../../components/skeletons';

const MessagesView = dynamic(() => import('../../../components/MessagesView'), {
  loading: () => <ModuleSkeleton variant="messages" />,
});

export default function MessagesPage() {
  const { currentUser, dark, tasks } = useDashboard();

  return (
    <Suspense fallback={<ModuleSkeleton variant="messages" />}>
      <MessagesView user={currentUser} dark={dark} tasks={tasks} />
    </Suspense>
  );
}
