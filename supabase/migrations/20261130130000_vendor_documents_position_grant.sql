-- Vendor documents: let sellers set `position` when they upload (2026-11-30).
--
-- 20261130100000 made the national ID two images, front (position 1) and back
-- (position 2), and /api/upload now sends `position` with every new document.
-- INSERT on vendor_documents is column-scoped (20261103000014) and `position`
-- was not in the list, so every document upload failed with
-- "permission denied for table vendor_documents".
--
-- `position` only orders a store's own images; the check keeps 1/2 for the
-- ID card sides and 0 for everything else.
begin;

grant insert (position) on public.vendor_documents to authenticated;

alter table public.vendor_documents drop constraint if exists vendor_documents_position_check;
alter table public.vendor_documents add constraint vendor_documents_position_check
  check (position = 0 or (type = 'national_id' and position in (1, 2)));

commit;
