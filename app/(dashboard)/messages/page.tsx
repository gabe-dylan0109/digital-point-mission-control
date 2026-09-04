'use client';

import { Suspense, useEffect, useState, useTransition } from 'react';
import dynamic from 'next/dynamic';
import { useDashboard } from '../../../components/dashboard-context';
import { ModuleSkeleton } from '../../../components/skeletons';

const MessagesView = dynamic(() => import('../../../components/MessagesView'), {
  loading: () => <ModuleSkeleton variant="messages" />,
});

export default function MessagesPage() {
  const { currentUser, dark, tasks } = useDashboard();
  const [mounted, setMounted] = useState(false);
  const [, startTransition] = useTransition();

  useEffect(() => {
    startTransition(() => {
      setMounted(true);
    });
  }, []);

  return (
    <Suspense fallback={<ModuleSkeleton variant="messages" />}>
      {mounted ? (
        <MessagesView user={currentUser} dark={dark} tasks={tasks} />
      ) : (
        <ModuleSkeleton variant="messages" />
      )}
    </Suspense>
  );
}
