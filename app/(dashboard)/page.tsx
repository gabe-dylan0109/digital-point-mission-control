'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useDashboard } from '../../components/dashboard-context';
import { ModuleSkeleton } from '../../components/skeletons';

const MissionBoard = dynamic(() => import('../../components/MissionBoard'), {
  loading: () => <ModuleSkeleton variant="board" />,
});

export default function BoardPage() {
  const {
    currentUser, tasks, setTasks, dark, auditLog, onAddAuditEntry, onDeleteTask,
  } = useDashboard();

  return (
    <Suspense fallback={<ModuleSkeleton variant="board" />}>
      <MissionBoard
        currentUser={currentUser}
        tasks={tasks}
        setTasks={fn => setTasks(fn)}
        dark={dark}
        auditLog={auditLog}
        onAddAuditEntry={onAddAuditEntry}
        onDeleteTask={onDeleteTask}
      />
    </Suspense>
  );
}
