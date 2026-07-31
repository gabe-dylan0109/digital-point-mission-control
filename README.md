# Digital Point — Mission Control

An internal operations platform: task/project management, department rosters, a
3D task-topology visualization, an executive-only financial/compliance vault,
and a shared knowledge base — built as a single-page, client-state Next.js
application ahead of a Supabase/Postgres backend integration.

## Tech Stack

- **Next.js 14** (App Router)
- **React** client-state — no routing library; `currentView` is a single piece
  of state in `app/page.tsx` that swaps which view renders, not a URL-driven
  route
- **Tailwind CSS** — Digital Point Industrial Concrete / Neo-Brutalist design
  language: material-honest surfaces, sharp 1px borders, no soft drop-shadows
- **React Three Fiber (`@react-three/fiber`) + `three`** — the Mission Board's
  3D Topology Map, an interactive constellation of task nodes rendered as
  particle-sphere orbs (`components/DynamicOrb.tsx`), with
  `@react-three/postprocessing` bloom and environmental fog for depth
- **lucide-react** for iconography

## Architecture

The entire app is currently client-only: `app/page.tsx` holds the top-level
`tasks`, `dmThreads`, and `auditLog` state and lifts mutator callbacks
(`setTasks`, `onAddTask`, `onUpdateTask`, `onDeleteTask`, etc.) down to each
view. All mock data — users, tasks, projects, client deals, Armory assets,
Knowledge Vault SOPs, the audit log — is centralized in `lib/data.ts`, alongside
the RBAC selector functions (`selectVisibleTasks`, `selectAssignableUsers`,
`selectVisibleSOPDocuments`, etc.) that every view is expected to read through
rather than filtering `USERS`/tasks ad hoc. `lib/types.ts` holds the shared
data model. This is the seam the upcoming Supabase integration will replace:
`lib/data.ts`'s exported constants become tables/queries, and the selector
functions become the shape of the RLS-backed queries or Server Actions that
replace them.

## RBAC / Clearance Tiers

Access is governed by a strict three-tier model, carried on each user's
`tier: string` field (e.g. `'Tier 1 — Executive'`) and checked primarily via
tier-substring helpers like `isExecutive()`:

- **Tier 1 — Executive.** Full visibility across every department, task, and
  Armory asset; the only tier with access to the Executive Vault (treasury,
  compliance, client intelligence, access control, and its own Kanban board).
  Can reassign a task to any user in any department.
- **Tier 2 — Department Head.** Scoped to their own department's tasks and
  Armory assets; can delegate sub-tasks to their department's Tier 3 staff.
- **Tier 3 — Employee/Contributor.** Sees only tasks assigned to them; no
  access to Department Ops' cross-team view or the Executive Vault.

Visibility rules are enforced centrally in `lib/data.ts` (`selectVisibleTasks`,
`selectVisibleArmoryAssets`, `selectVisibleSOPDocuments`, `selectAssignableUsers`)
rather than scattered per-component — any new view should read through these
rather than re-deriving tier logic locally.

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Validation

```bash
npx tsc --noEmit
npx next build
```
