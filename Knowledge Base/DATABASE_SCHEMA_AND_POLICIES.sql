-- ============================================================================
-- DIGITAL POINT ERP — CONSOLIDATED DATABASE SCHEMA, FUNCTIONS & RLS POLICIES
-- Knowledge Base Document 2 of 8   |   Compiled 2026-08-07
-- ============================================================================
--
-- PROVENANCE
--   Consolidated from: c:/Users/afriy/Desktop/dyl/infosec/Digital Point/overhaul/Digital point ERP 2/mission-control/supabase/migrations
--   Files included (1), in chronological (lexical) order:
--     00000000000000_remote_schema.sql
--
--   The migrations directory currently holds a single consolidated
--   `supabase db pull` dump rather than the incremental migration series.
--   That dump reflects the LIVE remote database and is therefore the
--   authoritative schema. It supersedes the previous 15 incremental files.
--
-- ENCODING ADVISORY (operational, affects deployment)
--   The source dump is encoded UTF-16LE with a BOM — the default of a
--   Windows PowerShell redirect (`supabase db pull > file.sql`). Postgres and
--   the Supabase CLI expect UTF-8; the dump's own header declares
--   `SET client_encoding = 'UTF8'`, which contradicts its actual bytes. Plain
--   UTF-8 tooling (grep, psql, CI diff) silently matches NOTHING against it.
--   THIS Knowledge Base copy has been transcoded to UTF-8 and is safe to read.
--   The original was left byte-for-byte untouched.
--
-- INVENTORY
--   Tables:    13
--   Functions: 17
--   Policies:  31
--
-- TABLES
--   armory_assets
--   armory_documents
--   audit_logs
--   client_deals
--   compliance_records
--   dm_messages
--   dm_participants
--   dm_threads
--   financials
--   profiles
--   project_budgets
--   subtasks
--   tasks
--
-- SECURITY DEFINER / HELPER FUNCTIONS
--   admin_update_user_access()
--   can_access_financials()
--   can_access_task()
--   capture_change()
--   get_user_department()
--   get_user_tier()
--   handle_new_user()
--   is_thread_participant()
--   reject_mutation()
--   set_armory_assets_updated_at()
--   set_armory_updated_at()
--   set_client_deals_updated_at()
--   set_compliance_records_updated_at()
--   set_financials_updated_at()
--   set_updated_at()
--   shares_dm_thread_with()
--   touch_dm_thread()
--
-- RLS POLICY MAP  (table <- policy)
-- armory_assets            <- armory_assets_delete_tier1_2
-- armory_assets            <- armory_assets_insert_tier1_2
-- armory_assets            <- armory_assets_read_authenticated
-- armory_assets            <- armory_assets_update_tier1_2
-- armory_documents         <- tier_gated_select
-- audit_logs               <- audit_logs_insert_authenticated
-- audit_logs               <- audit_logs_no_delete
-- audit_logs               <- audit_logs_no_update
-- audit_logs               <- audit_logs_select_own_mentions
-- audit_logs               <- audit_logs_select_tier1
-- client_deals             <- client_deals_tier1_access
-- compliance_records       <- compliance_records_tier1_access
-- dm_messages              <- dm_messages_insert_participant
-- dm_messages              <- dm_messages_select_participant
-- dm_participants          <- dm_participants_insert_self_or_member
-- dm_participants          <- dm_participants_select_participant
-- dm_participants          <- dm_participants_update_own
-- dm_threads               <- dm_threads_insert_authenticated
-- dm_threads               <- dm_threads_select_participant
-- financials               <- financials_tier1_finance_access
-- profiles                 <- Tier 1 users can update access columns
-- profiles                 <- Users can update own profile
-- profiles                 <- profiles_select_dm_counterparties
-- profiles                 <- profiles_select_own
-- profiles                 <- profiles_select_roster
-- project_budgets          <- project_budgets_tier1_access
-- subtasks                 <- subtasks_authenticated_all
-- tasks                    <- tasks_delete_scoped
-- tasks                    <- tasks_insert_own
-- tasks                    <- tasks_select_scoped
-- tasks                    <- tasks_update_scoped
--
-- ARCHITECTURAL NOTE — WHY SECURITY DEFINER IS EVERYWHERE
--   RLS in this database is deny-by-default. Several policies must consult
--   the caller's own profile row (tier, department) to decide access. Doing
--   that inline inside a policy ON public.profiles would re-enter the policy
--   being evaluated and abort with "infinite recursion detected in policy for
--   relation profiles". Every such lookup is therefore isolated in a
--   SECURITY DEFINER function which runs as the function owner, bypasses RLS
--   for one narrow scalar read, and breaks the cycle. This is a deliberate,
--   load-bearing pattern — not an oversight.
-- ============================================================================



-- ==============================================================================
-- MIGRATION: 00000000000000_remote_schema.sql
-- SOURCE: mission-control/supabase/migrations/00000000000000_remote_schema.sql
-- ==============================================================================




SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "forensics";


ALTER SCHEMA "forensics" OWNER TO "postgres";




ALTER SCHEMA "public" OWNER TO "postgres";


CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "public";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE OR REPLACE FUNCTION "forensics"."capture_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'forensics', 'public', 'pg_catalog'
    AS $$
declare
  v_old        jsonb;
  v_new        jsonb;
  v_record_id  uuid;
  v_prev_hash  text;
  v_payload    text;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);  v_record_id := new.id;
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);  v_new := to_jsonb(new);  v_record_id := new.id;
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);  v_record_id := old.id;
  end if;
 
  -- Hash-chain: each entry seals the fingerprint of its predecessor.
  select entry_hash into v_prev_hash
  from forensics.audit_logs
  order by id desc limit 1
  for update skip locked;
 
  v_payload := coalesce(v_prev_hash, 'GENESIS')
            || tg_op || tg_table_name
            || coalesce(auth.uid()::text, 'system')
            || coalesce(v_old::text, '') || coalesce(v_new::text, '')
            || clock_timestamp()::text;
 
  insert into forensics.audit_logs
    (actor_id, action, table_name, record_id,
     old_record, new_record, prev_hash, entry_hash)
  values
    (auth.uid(), tg_op, tg_table_name, v_record_id,
     v_old, v_new, v_prev_hash, encode(digest(v_payload, 'sha256'), 'hex'));
 
  return coalesce(new, old);
end;
$$;


ALTER FUNCTION "forensics"."capture_change"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "forensics"."reject_mutation"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
begin
  raise exception 'AUDIT_IMMUTABLE: audit_logs is append-only'
    using errcode = '42501';
end;
$$;


ALTER FUNCTION "forensics"."reject_mutation"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_update_user_access"("target_user_id" "uuid", "new_clearance" "text" DEFAULT NULL::"text", "new_vault_access" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  caller_tier integer;
BEGIN
  -- Caller identity comes from auth.uid(), never from an argument ΓÇö a
  -- client cannot claim to be someone else.
  SELECT tier INTO caller_tier FROM public.profiles WHERE id = auth.uid();

  -- NULL (no profile row) fails this check, so an unprovisioned session is
  -- rejected rather than slipping through a NULL comparison.
  IF caller_tier IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Tier 1 clearance required to modify access control.';
  END IF;

  IF new_vault_access IS NOT NULL AND new_vault_access NOT IN ('GRANTED', 'DENIED') THEN
    RAISE EXCEPTION 'Invalid vault_access value: %', new_vault_access;
  END IF;

  -- COALESCE keeps this a partial update: passing NULL for a parameter
  -- leaves that column untouched rather than blanking it.
  UPDATE public.profiles
  SET
    clearance = COALESCE(new_clearance, clearance),
    vault_access = COALESCE(new_vault_access, vault_access)
  WHERE id = target_user_id;
END;
$$;


ALTER FUNCTION "public"."admin_update_user_access"("target_user_id" "uuid", "new_clearance" "text", "new_vault_access" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."can_access_financials"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE profiles.id = auth.uid()
      AND profiles.tier = 1
  );
$$;


ALTER FUNCTION "public"."can_access_financials"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."can_access_task"("task_department" "text", "task_created_by" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE profiles.id = auth.uid()
      AND (
        profiles.tier = 1                          -- Tier 1: every task
        OR profiles.department = task_department    -- Tier 2/3: own department
        OR task_created_by = auth.uid()              -- own tasks, any department
      )
  );
$$;


ALTER FUNCTION "public"."can_access_task"("task_department" "text", "task_created_by" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_user_department"() RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT department FROM public.profiles WHERE id = auth.uid();
$$;


ALTER FUNCTION "public"."get_user_department"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_user_tier"() RETURNS integer
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT tier FROM public.profiles WHERE id = auth.uid();
$$;


ALTER FUNCTION "public"."get_user_tier"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, tier)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'full_name', new.email, 'Unknown User'),
    3
  );
  RETURN new;
END;
$$;


ALTER FUNCTION "public"."handle_new_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_thread_participant"("p_thread_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.dm_participants
    WHERE dm_participants.thread_id = p_thread_id
      AND dm_participants.user_id = auth.uid()
  );
$$;


ALTER FUNCTION "public"."is_thread_participant"("p_thread_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_armory_assets_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_armory_assets_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_armory_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_armory_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_client_deals_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_client_deals_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_compliance_records_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_compliance_records_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_financials_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_financials_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."shares_dm_thread_with"("p_user_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.dm_participants AS mine
    JOIN public.dm_participants AS theirs
      ON theirs.thread_id = mine.thread_id
    WHERE mine.user_id = auth.uid()
      AND theirs.user_id = p_user_id
  );
$$;


ALTER FUNCTION "public"."shares_dm_thread_with"("p_user_id" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."touch_dm_thread"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  UPDATE public.dm_threads SET updated_at = now() WHERE id = NEW.thread_id;
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."touch_dm_thread"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "forensics"."audit_logs" (
    "id" bigint NOT NULL,
    "occurred_at" timestamp with time zone DEFAULT "clock_timestamp"() NOT NULL,
    "actor_id" "uuid",
    "actor_role" "text" DEFAULT (("current_setting"('request.jwt.claims'::"text", true))::"jsonb" ->> 'role'::"text"),
    "action" "text" NOT NULL,
    "table_name" "text" NOT NULL,
    "record_id" "uuid" NOT NULL,
    "old_record" "jsonb",
    "new_record" "jsonb",
    "prev_hash" "text",
    "entry_hash" "text" NOT NULL,
    CONSTRAINT "audit_logs_action_check" CHECK (("action" = ANY (ARRAY['INSERT'::"text", 'UPDATE'::"text", 'DELETE'::"text"])))
);

ALTER TABLE ONLY "forensics"."audit_logs" FORCE ROW LEVEL SECURITY;


ALTER TABLE "forensics"."audit_logs" OWNER TO "postgres";


ALTER TABLE "forensics"."audit_logs" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "forensics"."audit_logs_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."armory_assets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" DEFAULT ''::"text" NOT NULL,
    "subtitle" "text" DEFAULT ''::"text" NOT NULL,
    "icon" "text" DEFAULT 'pin'::"text" NOT NULL,
    "url" "text",
    "pinned" boolean DEFAULT false NOT NULL,
    "department" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "armory_assets_icon_check" CHECK (("icon" = ANY (ARRAY['pin'::"text", 'key'::"text", 'database'::"text", 'external'::"text"])))
);


ALTER TABLE "public"."armory_assets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."armory_documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "department" "text" NOT NULL,
    "content" "text" NOT NULL,
    "minimum_tier" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "armory_documents_minimum_tier_check" CHECK (("minimum_tier" = ANY (ARRAY[1, 2, 3])))
);


ALTER TABLE "public"."armory_documents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."audit_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "type" "text" NOT NULL,
    "message" "text" NOT NULL,
    "task_id" "text",
    "actor_id" "uuid",
    "mentioned_user_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "audit_logs_type_check" CHECK (("type" = ANY (ARRAY['STATUS_UPDATE'::"text", 'ACCESS_DENIED'::"text", 'COMMENT_ADDED'::"text", 'TASK_ASSIGNED'::"text", 'MENTION'::"text"])))
);


ALTER TABLE "public"."audit_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."client_deals" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client" "text" DEFAULT ''::"text" NOT NULL,
    "deal" "text" DEFAULT ''::"text" NOT NULL,
    "last_contacted" "text" DEFAULT ''::"text" NOT NULL,
    "next_action" "text" DEFAULT ''::"text" NOT NULL,
    "stage" "text" DEFAULT 'NEGOTIATION'::"text" NOT NULL,
    "owner_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "client_deals_stage_check" CHECK (("stage" = ANY (ARRAY['NEGOTIATION'::"text", 'PENDING'::"text", 'CLOSED'::"text"])))
);


ALTER TABLE "public"."client_deals" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."compliance_records" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "obligation" "text" DEFAULT ''::"text" NOT NULL,
    "authority" "text" DEFAULT ''::"text" NOT NULL,
    "due" "text" DEFAULT ''::"text" NOT NULL,
    "amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'UPCOMING'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "compliance_records_status_check" CHECK (("status" = ANY (ARRAY['UPCOMING'::"text", 'DUE SOON'::"text", 'COMPLIANT'::"text", 'OVERDUE'::"text"])))
);


ALTER TABLE "public"."compliance_records" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."dm_messages" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "thread_id" "uuid" NOT NULL,
    "sender_id" "uuid" NOT NULL,
    "content" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."dm_messages" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."dm_participants" (
    "thread_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "joined_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_read_at" timestamp with time zone
);


ALTER TABLE "public"."dm_participants" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."dm_threads" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."dm_threads" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."financials" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "transaction_type" "text" NOT NULL,
    "category" "text",
    "entity_name" "text" NOT NULL,
    "amount" numeric(12,2) NOT NULL,
    "status" "text" DEFAULT 'Pending'::"text" NOT NULL,
    "due_date" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."financials" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "id" "uuid" NOT NULL,
    "full_name" "text" NOT NULL,
    "tier" integer DEFAULT 3 NOT NULL,
    "department" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "avatar_url" "text",
    "emergency_contact" "text",
    "clearance" "text",
    "vault_access" "text",
    CONSTRAINT "profiles_tier_check" CHECK (("tier" = ANY (ARRAY[1, 2, 3]))),
    CONSTRAINT "profiles_vault_access_check" CHECK (("vault_access" = ANY (ARRAY['GRANTED'::"text", 'DENIED'::"text"])))
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."project_budgets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "project_name" "text" NOT NULL,
    "allocated_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "spent_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."project_budgets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."subtasks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "task_id" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "is_completed" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."subtasks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tasks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "display_id" "text" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "department" "text" NOT NULL,
    "status" "text" DEFAULT 'backlog'::"text" NOT NULL,
    "priority" "text" DEFAULT 'MEDIUM'::"text" NOT NULL,
    "parent_task_id" "uuid",
    "due_date" "date",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "assignee_id" "uuid",
    CONSTRAINT "tasks_priority_check" CHECK (("priority" = ANY (ARRAY['LOW'::"text", 'MEDIUM'::"text", 'HIGH'::"text", 'CRITICAL'::"text"]))),
    CONSTRAINT "tasks_status_check" CHECK (("status" = ANY (ARRAY['backlog'::"text", 'in_progress'::"text", 'review'::"text", 'deployed'::"text"])))
);


ALTER TABLE "public"."tasks" OWNER TO "postgres";


ALTER TABLE ONLY "forensics"."audit_logs"
    ADD CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."armory_assets"
    ADD CONSTRAINT "armory_assets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."armory_documents"
    ADD CONSTRAINT "armory_documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."audit_logs"
    ADD CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."client_deals"
    ADD CONSTRAINT "client_deals_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."compliance_records"
    ADD CONSTRAINT "compliance_records_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."dm_messages"
    ADD CONSTRAINT "dm_messages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."dm_participants"
    ADD CONSTRAINT "dm_participants_pkey" PRIMARY KEY ("thread_id", "user_id");



ALTER TABLE ONLY "public"."dm_threads"
    ADD CONSTRAINT "dm_threads_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."financials"
    ADD CONSTRAINT "financials_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."project_budgets"
    ADD CONSTRAINT "project_budgets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."subtasks"
    ADD CONSTRAINT "subtasks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_display_id_key" UNIQUE ("display_id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_pkey" PRIMARY KEY ("id");



CREATE INDEX "idx_audit_actor" ON "forensics"."audit_logs" USING "btree" ("actor_id", "occurred_at" DESC);



CREATE INDEX "idx_audit_record" ON "forensics"."audit_logs" USING "btree" ("table_name", "record_id");



CREATE INDEX "idx_audit_timeline" ON "forensics"."audit_logs" USING "btree" ("occurred_at" DESC);



CREATE INDEX "idx_armory_assets_department" ON "public"."armory_assets" USING "btree" ("department");



CREATE INDEX "idx_audit_logs_created_at" ON "public"."audit_logs" USING "btree" ("created_at" DESC);



CREATE INDEX "idx_audit_logs_mentioned_user_id" ON "public"."audit_logs" USING "btree" ("mentioned_user_id");



CREATE INDEX "idx_client_deals_owner_id" ON "public"."client_deals" USING "btree" ("owner_id");



CREATE INDEX "idx_client_deals_stage" ON "public"."client_deals" USING "btree" ("stage");



CREATE INDEX "idx_compliance_records_status" ON "public"."compliance_records" USING "btree" ("status");



CREATE INDEX "idx_dm_messages_thread_created" ON "public"."dm_messages" USING "btree" ("thread_id", "created_at");



CREATE INDEX "idx_dm_participants_user_id" ON "public"."dm_participants" USING "btree" ("user_id");



CREATE INDEX "idx_tasks_assignee_id" ON "public"."tasks" USING "btree" ("assignee_id");



CREATE INDEX "subtasks_task_id_idx" ON "public"."subtasks" USING "btree" ("task_id");



CREATE OR REPLACE TRIGGER "trg_audit_no_delete" BEFORE DELETE ON "forensics"."audit_logs" FOR EACH ROW EXECUTE FUNCTION "forensics"."reject_mutation"();



CREATE OR REPLACE TRIGGER "trg_audit_no_truncate" BEFORE TRUNCATE ON "forensics"."audit_logs" FOR EACH STATEMENT EXECUTE FUNCTION "forensics"."reject_mutation"();



CREATE OR REPLACE TRIGGER "trg_audit_no_update" BEFORE UPDATE ON "forensics"."audit_logs" FOR EACH ROW EXECUTE FUNCTION "forensics"."reject_mutation"();



CREATE OR REPLACE TRIGGER "armory_assets_set_updated_at" BEFORE UPDATE ON "public"."armory_assets" FOR EACH ROW EXECUTE FUNCTION "public"."set_armory_assets_updated_at"();



CREATE OR REPLACE TRIGGER "armory_documents_set_updated_at" BEFORE UPDATE ON "public"."armory_documents" FOR EACH ROW EXECUTE FUNCTION "public"."set_armory_updated_at"();



CREATE OR REPLACE TRIGGER "client_deals_set_updated_at" BEFORE UPDATE ON "public"."client_deals" FOR EACH ROW EXECUTE FUNCTION "public"."set_client_deals_updated_at"();



CREATE OR REPLACE TRIGGER "compliance_records_set_updated_at" BEFORE UPDATE ON "public"."compliance_records" FOR EACH ROW EXECUTE FUNCTION "public"."set_compliance_records_updated_at"();



CREATE OR REPLACE TRIGGER "dm_messages_touch_thread" AFTER INSERT ON "public"."dm_messages" FOR EACH ROW EXECUTE FUNCTION "public"."touch_dm_thread"();



CREATE OR REPLACE TRIGGER "financials_set_updated_at" BEFORE UPDATE ON "public"."financials" FOR EACH ROW EXECUTE FUNCTION "public"."set_financials_updated_at"();



CREATE OR REPLACE TRIGGER "tasks_set_updated_at" BEFORE UPDATE ON "public"."tasks" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



ALTER TABLE ONLY "public"."audit_logs"
    ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."audit_logs"
    ADD CONSTRAINT "audit_logs_mentioned_user_id_fkey" FOREIGN KEY ("mentioned_user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."client_deals"
    ADD CONSTRAINT "client_deals_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."dm_messages"
    ADD CONSTRAINT "dm_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."dm_messages"
    ADD CONSTRAINT "dm_messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "public"."dm_threads"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."dm_participants"
    ADD CONSTRAINT "dm_participants_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "public"."dm_threads"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."dm_participants"
    ADD CONSTRAINT "dm_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."subtasks"
    ADD CONSTRAINT "subtasks_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_parent_task_id_fkey" FOREIGN KEY ("parent_task_id") REFERENCES "public"."tasks"("id") ON DELETE SET NULL;



ALTER TABLE "forensics"."audit_logs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "Tier 1 users can update access columns" ON "public"."profiles" FOR UPDATE TO "authenticated" USING (("public"."get_user_tier"() = 1)) WITH CHECK (("public"."get_user_tier"() = 1));



CREATE POLICY "Users can update own profile" ON "public"."profiles" FOR UPDATE TO "authenticated" USING (("auth"."uid"() = "id")) WITH CHECK (("auth"."uid"() = "id"));



ALTER TABLE "public"."armory_assets" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "armory_assets_delete_tier1_2" ON "public"."armory_assets" FOR DELETE TO "authenticated" USING (("public"."get_user_tier"() <= 2));



CREATE POLICY "armory_assets_insert_tier1_2" ON "public"."armory_assets" FOR INSERT TO "authenticated" WITH CHECK (("public"."get_user_tier"() <= 2));



CREATE POLICY "armory_assets_read_authenticated" ON "public"."armory_assets" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "armory_assets_update_tier1_2" ON "public"."armory_assets" FOR UPDATE TO "authenticated" USING (("public"."get_user_tier"() <= 2)) WITH CHECK (("public"."get_user_tier"() <= 2));



ALTER TABLE "public"."armory_documents" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."audit_logs" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "audit_logs_insert_authenticated" ON "public"."audit_logs" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "audit_logs_no_delete" ON "public"."audit_logs" FOR DELETE TO "authenticated" USING (false);



CREATE POLICY "audit_logs_no_update" ON "public"."audit_logs" FOR UPDATE TO "authenticated" USING (false);



CREATE POLICY "audit_logs_select_own_mentions" ON "public"."audit_logs" FOR SELECT TO "authenticated" USING (("mentioned_user_id" = "auth"."uid"()));



CREATE POLICY "audit_logs_select_tier1" ON "public"."audit_logs" FOR SELECT TO "authenticated" USING (("public"."get_user_tier"() = 1));



ALTER TABLE "public"."client_deals" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "client_deals_tier1_access" ON "public"."client_deals" TO "authenticated" USING (("public"."get_user_tier"() = 1)) WITH CHECK (("public"."get_user_tier"() = 1));



ALTER TABLE "public"."compliance_records" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "compliance_records_tier1_access" ON "public"."compliance_records" TO "authenticated" USING (("public"."get_user_tier"() = 1)) WITH CHECK (("public"."get_user_tier"() = 1));



ALTER TABLE "public"."dm_messages" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "dm_messages_insert_participant" ON "public"."dm_messages" FOR INSERT TO "authenticated" WITH CHECK (("public"."is_thread_participant"("thread_id") AND ("sender_id" = "auth"."uid"())));



CREATE POLICY "dm_messages_select_participant" ON "public"."dm_messages" FOR SELECT TO "authenticated" USING ("public"."is_thread_participant"("thread_id"));



ALTER TABLE "public"."dm_participants" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "dm_participants_insert_self_or_member" ON "public"."dm_participants" FOR INSERT TO "authenticated" WITH CHECK ((("user_id" = "auth"."uid"()) OR "public"."is_thread_participant"("thread_id")));



CREATE POLICY "dm_participants_select_participant" ON "public"."dm_participants" FOR SELECT TO "authenticated" USING ("public"."is_thread_participant"("thread_id"));



CREATE POLICY "dm_participants_update_own" ON "public"."dm_participants" FOR UPDATE TO "authenticated" USING (("user_id" = "auth"."uid"())) WITH CHECK (("user_id" = "auth"."uid"()));



ALTER TABLE "public"."dm_threads" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "dm_threads_insert_authenticated" ON "public"."dm_threads" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "dm_threads_select_participant" ON "public"."dm_threads" FOR SELECT TO "authenticated" USING ("public"."is_thread_participant"("id"));



ALTER TABLE "public"."financials" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "financials_tier1_finance_access" ON "public"."financials" TO "authenticated" USING ("public"."can_access_financials"()) WITH CHECK ("public"."can_access_financials"());



ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "profiles_select_dm_counterparties" ON "public"."profiles" FOR SELECT TO "authenticated" USING ("public"."shares_dm_thread_with"("id"));



CREATE POLICY "profiles_select_own" ON "public"."profiles" FOR SELECT TO "authenticated" USING (("auth"."uid"() = "id"));



CREATE POLICY "profiles_select_roster" ON "public"."profiles" FOR SELECT TO "authenticated" USING ((("public"."get_user_tier"() = 1) OR (NOT ("department" IS DISTINCT FROM "public"."get_user_department"()))));



ALTER TABLE "public"."project_budgets" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "project_budgets_tier1_access" ON "public"."project_budgets" TO "authenticated" USING (("public"."get_user_tier"() = 1)) WITH CHECK (("public"."get_user_tier"() = 1));



ALTER TABLE "public"."subtasks" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "subtasks_authenticated_all" ON "public"."subtasks" TO "authenticated" USING (true) WITH CHECK (true);



ALTER TABLE "public"."tasks" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "tasks_delete_scoped" ON "public"."tasks" FOR DELETE TO "authenticated" USING ("public"."can_access_task"("department", "created_by"));



CREATE POLICY "tasks_insert_own" ON "public"."tasks" FOR INSERT TO "authenticated" WITH CHECK (("created_by" = "auth"."uid"()));



CREATE POLICY "tasks_select_scoped" ON "public"."tasks" FOR SELECT TO "authenticated" USING ("public"."can_access_task"("department", "created_by"));



CREATE POLICY "tasks_update_scoped" ON "public"."tasks" FOR UPDATE TO "authenticated" USING ("public"."can_access_task"("department", "created_by")) WITH CHECK ("public"."can_access_task"("department", "created_by"));



CREATE POLICY "tier_gated_select" ON "public"."armory_documents" FOR SELECT USING (("public"."get_user_tier"() <= "minimum_tier"));





ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";


ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."dm_messages";



GRANT USAGE ON SCHEMA "forensics" TO "mc_auditor";



REVOKE USAGE ON SCHEMA "public" FROM PUBLIC;
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";










































GRANT ALL ON FUNCTION "public"."admin_update_user_access"("target_user_id" "uuid", "new_clearance" "text", "new_vault_access" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."admin_update_user_access"("target_user_id" "uuid", "new_clearance" "text", "new_vault_access" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_update_user_access"("target_user_id" "uuid", "new_clearance" "text", "new_vault_access" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."can_access_financials"() TO "anon";
GRANT ALL ON FUNCTION "public"."can_access_financials"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."can_access_financials"() TO "service_role";



GRANT ALL ON FUNCTION "public"."can_access_task"("task_department" "text", "task_created_by" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."can_access_task"("task_department" "text", "task_created_by" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."can_access_task"("task_department" "text", "task_created_by" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_user_department"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_user_department"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_user_department"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_user_department"() TO "service_role";



GRANT ALL ON FUNCTION "public"."get_user_tier"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_user_tier"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_user_tier"() TO "service_role";



GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "anon";
GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "service_role";



GRANT ALL ON FUNCTION "public"."is_thread_participant"("p_thread_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_thread_participant"("p_thread_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_thread_participant"("p_thread_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."set_armory_assets_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_armory_assets_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_armory_assets_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_armory_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_armory_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_armory_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_client_deals_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_client_deals_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_client_deals_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_compliance_records_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_compliance_records_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_compliance_records_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_financials_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_financials_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_financials_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."shares_dm_thread_with"("p_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."shares_dm_thread_with"("p_user_id" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."shares_dm_thread_with"("p_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."shares_dm_thread_with"("p_user_id" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."touch_dm_thread"() TO "anon";
GRANT ALL ON FUNCTION "public"."touch_dm_thread"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."touch_dm_thread"() TO "service_role";


















GRANT SELECT ON TABLE "forensics"."audit_logs" TO "mc_auditor";



GRANT ALL ON TABLE "public"."armory_assets" TO "anon";
GRANT ALL ON TABLE "public"."armory_assets" TO "authenticated";
GRANT ALL ON TABLE "public"."armory_assets" TO "service_role";



GRANT ALL ON TABLE "public"."armory_documents" TO "anon";
GRANT ALL ON TABLE "public"."armory_documents" TO "authenticated";
GRANT ALL ON TABLE "public"."armory_documents" TO "service_role";



GRANT ALL ON TABLE "public"."audit_logs" TO "anon";
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."audit_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."audit_logs" TO "service_role";



GRANT ALL ON TABLE "public"."client_deals" TO "anon";
GRANT ALL ON TABLE "public"."client_deals" TO "authenticated";
GRANT ALL ON TABLE "public"."client_deals" TO "service_role";



GRANT ALL ON TABLE "public"."compliance_records" TO "anon";
GRANT ALL ON TABLE "public"."compliance_records" TO "authenticated";
GRANT ALL ON TABLE "public"."compliance_records" TO "service_role";



GRANT ALL ON TABLE "public"."dm_messages" TO "anon";
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."dm_messages" TO "authenticated";
GRANT ALL ON TABLE "public"."dm_messages" TO "service_role";



GRANT ALL ON TABLE "public"."dm_participants" TO "anon";
GRANT ALL ON TABLE "public"."dm_participants" TO "authenticated";
GRANT ALL ON TABLE "public"."dm_participants" TO "service_role";



GRANT ALL ON TABLE "public"."dm_threads" TO "anon";
GRANT ALL ON TABLE "public"."dm_threads" TO "authenticated";
GRANT ALL ON TABLE "public"."dm_threads" TO "service_role";



GRANT ALL ON TABLE "public"."financials" TO "anon";
GRANT ALL ON TABLE "public"."financials" TO "authenticated";
GRANT ALL ON TABLE "public"."financials" TO "service_role";



GRANT ALL ON TABLE "public"."profiles" TO "anon";
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."profiles" TO "service_role";



GRANT UPDATE("full_name") ON TABLE "public"."profiles" TO "authenticated";



GRANT UPDATE("avatar_url") ON TABLE "public"."profiles" TO "authenticated";



GRANT UPDATE("emergency_contact") ON TABLE "public"."profiles" TO "authenticated";



GRANT ALL ON TABLE "public"."project_budgets" TO "anon";
GRANT ALL ON TABLE "public"."project_budgets" TO "authenticated";
GRANT ALL ON TABLE "public"."project_budgets" TO "service_role";



GRANT ALL ON TABLE "public"."subtasks" TO "anon";
GRANT ALL ON TABLE "public"."subtasks" TO "authenticated";
GRANT ALL ON TABLE "public"."subtasks" TO "service_role";



GRANT ALL ON TABLE "public"."tasks" TO "anon";
GRANT ALL ON TABLE "public"."tasks" TO "authenticated";
GRANT ALL ON TABLE "public"."tasks" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";




























