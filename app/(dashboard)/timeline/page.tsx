'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useDashboard } from '../../../components/dashboard-context';
import { ModuleSkeleton } from '../../../components/skeletons';

const TimelineCalendar = dynamic(() => import('../../../components/TimelineCalendar'), {
  loading: () => <ModuleSkeleton variant="calendar" />,
});

export default function TimelinePage() {
  const { currentUser, tasks, setTasks, dark } = useDashboard();

  return (
    <Suspense fallback={<ModuleSkeleton variant="calendar" />}>
      <TimelineCalendar
        currentUser={currentUser}
        tasks={tasks}
        setTasks={fn => setTasks(fn)}
        dark={dark}
      />
    </Suspense>
  );
}
