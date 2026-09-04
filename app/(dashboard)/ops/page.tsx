'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useDashboard } from '../../../components/dashboard-context';
import { ModuleSkeleton } from '../../../components/skeletons';

const DepartmentOps = dynamic(() => import('../../../components/DepartmentOps'), {
  loading: () => <ModuleSkeleton variant="table" />,
});

export default function OpsPage() {
  const { currentUser, tasks, dark, onUpdateTask, onDeleteTask } = useDashboard();

  return (
    <Suspense fallback={<ModuleSkeleton variant="table" />}>
      <DepartmentOps
        currentUser={currentUser}
        tasks={tasks}
        dark={dark}
        onUpdateTask={onUpdateTask}
        onDeleteTask={onDeleteTask}
      />
    </Suspense>
  );
}
