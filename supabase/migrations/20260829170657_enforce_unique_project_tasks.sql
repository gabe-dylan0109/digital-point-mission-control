CREATE UNIQUE INDEX IF NOT EXISTS tasks_project_title_unique ON public.tasks (project_id, lower(btrim(title)));
