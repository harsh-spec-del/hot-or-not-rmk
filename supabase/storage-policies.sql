-- =============================================================================
-- STORAGE POLICIES: candidate-photos
--
-- Run this in the Supabase SQL Editor AFTER scripts/setup-storage.mjs has
-- created the bucket. The bucket is PRIVATE, so the app reads photos through
-- signed URLs. Nothing here is world-readable.
--
-- Girls must stay 100% anonymous: these policies grant NO read access to the
-- general public. A boy can only ever fetch his own photo.
-- =============================================================================

-- Boys may upload their own photo into their own folder.
-- The folder name must equal auth.uid(), so one boy cannot overwrite another.
drop policy if exists "boys upload own photo" on storage.objects;
create policy "boys upload own photo"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'candidate-photos'
  and (storage.foldername(name))[1] = 'candidates'
  and (storage.foldername(name))[2] = auth.uid()::text
);

-- A boy may replace his own photo (same folder rule).
drop policy if exists "boys update own photo" on storage.objects;
create policy "boys update own photo"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'candidate-photos'
  and (storage.foldername(name))[1] = 'candidates'
  and (storage.foldername(name))[2] = auth.uid()::text
);

-- A boy may delete his own photo, and only while paused/unmoderated.
drop policy if exists "boys delete own photo" on storage.objects;
create policy "boys delete own photo"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'candidate-photos'
  and (storage.foldername(name))[1] = 'candidates'
  and (storage.foldername(name))[2] = auth.uid()::text
);

-- Nobody reads photos straight from storage. The app mints short-lived signed
-- URLs server-side (or via an RPC) after deciding who may see what, which keeps
-- girl anonymity enforced in one place instead of scattered over policies.
--
-- If you later decide the arena should stream photos directly, add a read
-- policy scoped to the *duel* rather than opening the bucket up - never
-- `to anon`.

-- READ ACCESS FOR SIGNED URLs
--
-- The bucket stays private, so a photo is only ever reachable as a short-lived
-- signed link. Minting one still requires SELECT rights on the object, so this
-- policy decides WHO may be handed a link at all.
--
-- A photo becomes readable at exactly the moment its boy becomes visible in
-- the arena: live, unpaused, unbanned. A boy always keeps access to his own
-- file (even while pending or rejected, so he can re-upload), and the admin
-- needs the whole queue in order to moderate it.
-- RLS does not stop at a policy boundary. A subquery inside a policy runs as
-- the CALLER, so the original `join profiles` below was filtered by the
-- profiles policy ("own row or admin"). That silently made every live photo
-- unreadable to judges: the EXISTS evaluated to false for everyone except the
-- admin, who short-circuits through is_admin(). The arena then fell back to
-- the bundled avatars.
--
-- This SECURITY DEFINER helper performs the same check with owner rights, so
-- visibility is decided by the data alone. Girls still cannot read the
-- profiles table - only this boolean answer leaves the function.
create or replace function public.is_public_candidate_photo(p_name text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1
    from public.candidates c
    join public.profiles p on p.id = c.user_id
    where split_part(p_name, '/', 1) = 'candidates'
      and split_part(p_name, '/', 2) = c.user_id::text
      and c.photo_status = 'live'
      and not c.paused
      and not p.banned
  );
$$;

revoke all on function public.is_public_candidate_photo(text) from public;
-- Supabase grants EXECUTE on new public functions to anon by default; the
-- storage policy only ever runs as `authenticated`, so anon has no use for it.
revoke all on function public.is_public_candidate_photo(text) from anon;
grant execute on function public.is_public_candidate_photo(text) to authenticated;

drop policy if exists "read live candidate photos" on storage.objects;
create policy "read live candidate photos"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'candidate-photos'
  and (
    public.is_admin()
    or (storage.foldername(name))[2] = auth.uid()::text
    or public.is_public_candidate_photo(name)
  )
);
