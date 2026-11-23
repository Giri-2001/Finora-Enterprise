-- PAISARULE C-ADMIN-R49-B
-- MIGRATION V4 - SINGLE MASTER ADMIN GUARD
-- REVIEW DRAFT ONLY - DO NOT EXECUTE
-- Requires Migration V3.
-- Existing duplicate MASTER_ADMIN rows cause index creation to fail.

BEGIN;

CREATE UNIQUE INDEX paisarule_single_master_admin_idx
  ON paisarule_admin.admins (role);

COMMIT;