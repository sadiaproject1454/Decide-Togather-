-- ============================================================================
-- Phase 6.6.2 Manual Rollback Script
-- Target forward migration: 20261219000002_action_items.sql
--
-- IMPORTANT:
--   1. Stored outside supabase/migrations/ so Supabase CLI does NOT auto-run it.
--   2. Deploy reverted application code before executing this script so the app
--      does not query or mutate public.action_items after removal.
--   3. Preserves all prior tables, decisions, finalizations, and voting data.
-- ============================================================================

begin;

-- 1. Drop Phase 6.6.2 triggers & trigger functions
drop trigger if exists trg_protect_action_item_integrity on public.action_items;
drop function if exists private.protect_action_item_integrity();

drop trigger if exists trg_prepare_action_item on public.action_items;
drop function if exists private.prepare_action_item();

-- 2. Drop public.action_items (cascades its policies, indexes, constraints, grants)
drop table if exists public.action_items;

-- 3. Drop Phase 6.6.2 private helper functions
drop function if exists private.is_action_item_user_deleted(uuid);
drop function if exists private.is_user_in_workspace(bigint, uuid);

commit;
