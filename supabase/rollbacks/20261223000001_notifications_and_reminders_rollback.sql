-- ============================================================================
-- Rollback Script for Phase 6.6.8:
--   supabase/migrations/20261223000001_notifications_and_reminders.sql
--
-- Purpose:
--   Cleanly removes ONLY the database tables, triggers, functions, RLS policies,
--   grants, and indexes introduced by Phase 6.6.8, restoring the exact prior
--   Phase 6.6.4 database state without modifying earlier migrations or data.
-- ============================================================================

-- 1. Drop AFTER triggers on existing tables
drop trigger if exists trg_cleanup_removed_member_notifications on public.workspace_members;
drop trigger if exists trg_notify_decision_finalized on public.decision_finalizations;
drop trigger if exists trg_notify_action_item_events on public.action_items;
drop trigger if exists trg_notify_new_decision on public.decisions;
drop trigger if exists trg_notify_workspace_invitation_events on public.workspace_invitations;
drop trigger if exists trg_init_user_notification_preferences on public.users;

-- 2. Drop triggers on Phase 6.6.8 tables
drop trigger if exists trg_protect_notification_integrity on public.notifications;
drop trigger if exists trg_protect_notification_preferences on public.notification_preferences;

-- 3. Drop public RPCs introduced by Phase 6.6.8
drop function if exists public.mark_all_notifications_read();
drop function if exists public.sync_my_deadline_reminders();

-- 4. Drop private trigger & helper functions introduced by Phase 6.6.8
drop function if exists private.cleanup_removed_member_notifications();
drop function if exists private.notify_decision_finalized();
drop function if exists private.notify_action_item_events();
drop function if exists private.notify_new_decision();
drop function if exists private.notify_workspace_invitation_events();
drop function if exists private.enqueue_notification(uuid, bigint, bigint, bigint, bigint, uuid, text, text, text, text, jsonb, text);
drop function if exists private.protect_notification_integrity();
drop function if exists private.is_notification_actor_deleted(uuid);
drop function if exists private.can_view_notification(uuid, bigint, text, bigint);
drop function if exists private.protect_notification_preferences();
drop function if exists private.init_user_notification_preferences();

-- 5. Drop Phase 6.6.8 tables (cascades their RLS policies, grants, constraints, and indexes)
drop table if exists public.notifications;
drop table if exists public.notification_preferences;

-- NOTE:
-- decisions_id_workspace_id_unique was already created in Phase 6.5/6.6.2/6.6.4
-- (referenced by action_items, decision_finalizations, and decision_activities)
-- and is intentionally NOT dropped here.
