import { ModuleSkeleton } from '../../components/skeletons';

/**
 * Instant main-pane shell. Nested inside the dashboard layout, so the
 * sidebar stays mounted while this replaces the outgoing module on click.
 */
export default function DashboardLoading() {
  return <ModuleSkeleton variant="board" />;
}
