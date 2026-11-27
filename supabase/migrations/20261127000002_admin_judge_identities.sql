-- =============================================================================
-- Admin console: judge identities + moderation
--
-- The owner has deliberately relaxed the "girls are anonymous even to the
-- admin" rule: vote manipulation from judge accounts cannot be investigated
-- without knowing which account is which.
--
-- The trade-off is contained on purpose:
--
--   * Emails are returned ONLY by admin_dashboard(), which calls
--     admin_require() and raises 'Permission Denied' for every non-admin.
--   * profiles RLS is untouched, so a judge still cannot read another judge's
--     row. Nothing here widens what a student can see.
--   * Each judge row carries the email, join time, last activity and vote
--     counts, so clusters of accounts can be spotted and banned by id.
--   * recent_votes now carries voter_id so a vote can be tied to a judge
--     without guessing from the alias.
--
-- Boys are unaffected: they are still known by stage name.
-- =============================================================================

create or replace function public.admin_dashboard()
returns jsonb
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
  v_email text := admin_require();
  v_cfg jsonb;
begin
  select value into v_cfg from app_config where key = 'system';

  return jsonb_build_object(
    'admin_email', v_email,
    'voting_enabled', coalesce((v_cfg->>'voting_enabled')::boolean, true),

    'totals', jsonb_build_object(
      'candidates', (select count(*) from candidates),
      'live_candidates', (select count(*) from candidates where photo_status = 'live' and not paused),
      'pending_photos', (select count(*) from candidates where photo_status in ('pending', 'hidden')),
      'judges', (select count(*) from voters),
      'votes', (select count(*) from votes),
      'profiles', (select count(*) from profiles),
      'open_reports', (select count(*) from reports)
    ),

    'today', jsonb_build_object(
      'votes', (select count(*) from votes where created_at >= current_date),
      'signups', (select count(*) from profiles where created_at >= current_date),
      'duels', (select count(*) from duels_issued where issued_at >= current_date)
    ),

    'storage', jsonb_build_object(
      'bucket', 'candidate-photos',
      'photos', (select count(*) from storage.objects where bucket_id = 'candidate-photos'),
      'bytes', coalesce((select sum((metadata->>'size')::bigint)
                         from storage.objects where bucket_id = 'candidate-photos'), 0),
      'limit_bytes', 1073741824
    ),

    -- The live vote ledger. voter_id is included so a suspicious vote can be
    -- tied straight to the judge row below (and banned from there).
    'recent_votes', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select v.id,
               v.created_at,
               v.weight,
               v.is_upset,
               v.voter_id,
               ju.alias as voter_alias,
               case when v.is_upset then 'UPSET' else 'favourite' end as delta_note,
               lw.stage_name as winner_name,
               lw.elo       as winner_elo,
               ll.stage_name as loser_name,
               ll.elo       as loser_elo
        from votes v
        join candidates lw on lw.user_id = v.winner_id
        join candidates ll on ll.user_id = v.loser_id
        left join voters ju on ju.user_id = v.voter_id
        order by v.created_at desc
        limit 25
      ) t
    ), '[]'::jsonb),

    -- Vault-only identity view: email plus enough context to spot a cluster
    -- of accounts created together or voting in lockstep.
    'recent_signups', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select p.id, p.role, p.banned, p.created_at,
               coalesce(nullif(trim(p.email_canonical), ''), u.email) as email,
               coalesce(c.stage_name, v.alias, 'New account') as label
        from profiles p
        left join auth.users u on u.id = p.id
        left join candidates c on c.user_id = p.id
        left join voters    v on v.user_id = p.id
        order by p.created_at desc
        limit 25
      ) t
    ), '[]'::jsonb),

    -- Judges worth a look, now with the identity the owner asked for.
    'voter_watch', coalesce((
      select jsonb_agg(row_to_json(t) order by t.votes_cast desc)
      from (
        select v.user_id,
               v.alias,
               coalesce(nullif(trim(p.email_canonical), ''), u.email) as email,
               p.banned,
               p.created_at as joined_at,
               v.last_active_date,
               v.energy_left,
               v.streak,
               v.xp,
               v.level,
               (select count(*) from votes vo where vo.voter_id = v.user_id
                  and vo.created_at >= current_date) as votes_today,
               (select count(*) from votes vo where vo.voter_id = v.user_id) as votes_cast,
               -- BINGE: emptied the whole battery in one sitting, fifty times over.
               case when v.energy_left = 0
                     and (select count(*) from votes vo where vo.voter_id = v.user_id) >= 50
                    then 'BINGE (50 straight)'
                    else 'NORMAL' end as flag
        from voters v
        join profiles p on p.id = v.user_id
        left join auth.users u on u.id = v.user_id
        order by votes_cast desc, v.streak desc
        limit 100
      ) t
    ), '[]'::jsonb),

    'photo_queue', coalesce((
      select jsonb_agg(row_to_json(t) order by t.queued_at)
      from (
        select c.user_id, c.stage_name, c.dept, c.year, c.section,
               c.photo_path, c.photo_status,
               coalesce(c.photo_changed_at, now()) as queued_at
        from candidates c
        where c.photo_status in ('pending', 'hidden')
        order by c.photo_changed_at asc nulls first
      ) t
    ), '[]'::jsonb),

    'reports', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select r.id, r.candidate_id, r.reason, r.created_at,
               c.stage_name, c.photo_status, c.paused
        from reports r
        join candidates c on c.user_id = r.candidate_id
        order by r.created_at desc
        limit 25
      ) t
    ), '[]'::jsonb),

    -- Every observable campus event in one feed: what the admin did, who
    -- joined, and what got judged. Built by unioning the real tables, so a
    -- line can only exist if the event happened.
    'activity', coalesce((
      select jsonb_agg(row_to_json(t) order by t.ts desc)
      from (
        select id::text as id,
               'admin' as kind,
               admin_email as actor,
               action || coalesce(' · ' || target_id, '') as detail,
               created_at as ts
        from admin_audit_logs

        union all

        select ('signup-' || p.id)::text,
               'signup',
               coalesce(c.stage_name, v.alias, 'New account'),
               case when p.role = 'boy'
                    then 'Boy candidate registered'
                    else 'Girl judge registered' end,
               p.created_at
        from profiles p
        left join candidates c on c.user_id = p.id
        left join voters v on v.user_id = p.id

        union all

        select ('vote-' || vo.id)::text,
               'vote',
               coalesce(lw.stage_name, 'Unknown'),
               'beat ' || coalesce(ll.stage_name, 'Unknown')
                  || case when vo.is_upset then ' · UPSET' else '' end,
               vo.created_at
        from votes vo
        join candidates lw on lw.user_id = vo.winner_id
        join candidates ll on ll.user_id = vo.loser_id

        order by ts desc
        limit 80
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.admin_dashboard() is
  'Single admin payload. Judge emails are returned to the vault only; admin_require() rejects every non-admin caller.';
