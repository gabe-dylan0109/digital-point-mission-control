DROP POLICY IF EXISTS "tasks_select_scoped" ON public.tasks;
CREATE POLICY "tasks_select_scoped" ON public.tasks FOR SELECT TO authenticated USING (public.can_read_task(department, created_by) OR assignee_id = auth.uid());

DROP POLICY IF EXISTS "tasks_classification_tier1_only" ON public.tasks;
CREATE POLICY "tasks_classification_tier1_only" ON public.tasks AS RESTRICTIVE FOR SELECT TO authenticated USING (classification <> 'executive' OR public.get_user_tier() = 1 OR assignee_id = auth.uid());
