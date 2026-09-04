'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useDashboard } from '../../../components/dashboard-context';
import { ModuleSkeleton } from '../../../components/skeletons';

const ExecutiveVault = dynamic(() => import('../../../components/ExecutiveVault'), {
  loading: () => <ModuleSkeleton variant="vault" />,
});

export default function VaultPage() {
  const { currentUser, dark, auditLog, tasks, onUpdateTask, onDeleteTask } = useDashboard();

  return (
    <Suspense fallback={<ModuleSkeleton variant="vault" />}>
      <ExecutiveVault
        currentUser={currentUser}
        dark={dark}
        auditLog={auditLog}
        tasks={tasks}
        onUpdateTask={onUpdateTask}
        onDeleteTask={onDeleteTask}
      />
    </Suspense>
  );
}
