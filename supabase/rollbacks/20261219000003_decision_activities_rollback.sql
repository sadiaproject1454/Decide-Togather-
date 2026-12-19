-- ============================================================================
-- Phase 6.6.4 Manual Rollback Script
-- Target forward migration: 20261219000003_decision_activities.sql
--
-- IMPORTANT:
--   1. Stored outside supabase/migrations/ so Supabase CLI does NOT auto-run it.
--   2. Deploy reverted application code before executing this script so the app
--      does not query public.decision_activities after removal.
--   3. Preserves all decisions, options, evidence, pros/cons, finalization
--      history (decision_finalizations), voting data, and action_items.
-- ============================================================================

begin;

-- 1. Drop AFTER activity triggers & trigger functions
drop trigger if exists trg_log_action_item_changes on public.action_items;
drop function if exists private.log_action_item_changes();

drop trigger if exists trg_log_decision_finalization_changes on public.decision_finalizations;
drop function if exists private.log_decision_finalization_changes();

drop trigger if exists trg_log_option_point_changes on public.decision_option_points;
drop function if exists private.log_option_point_changes();

drop trigger if exists trg_log_evidence_changes on public.evidence;
drop function if exists private.log_evidence_changes();

drop trigger if exists trg_log_decision_option_changes on public.decision_options;
drop function if exists private.log_decision_option_changes();

drop trigger if exists trg_log_decision_changes on public.decisions;
drop function if exists private.log_decision_changes();

-- 2. Drop activity recorder helper & table (cascades policies, indexes, constraints, grants)
drop table if exists public.decision_activities;
drop function if exists private.record_decision_activity(bigint, bigint, uuid, text, text, jsonb);

commit;
