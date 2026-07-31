'use server';

// Scaffold only — no real Task CRUD is wired to Supabase yet. Every mutation
// in the current app (setTasks/onAddTask/onUpdateTask/onDeleteTask in
// app/page.tsx, and lib/data.ts's mock arrays) still runs entirely in
// client state. This file exists so the upcoming Task Sprint has a real
// 'use server' module to add exported async actions to, per the Server
// Logic doctrine (all server-side data mutations isolated in Server
// Actions). A 'use server' file may only export async functions, so a
// placeholder is provided rather than leaving the file with zero exports.
export async function placeholderTaskAction(): Promise<never> {
  throw new Error('Not implemented — scaffolded ahead of the Supabase Task Sprint.');
}
