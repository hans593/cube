-- Den planlagte Claude-oppgaven bruker bare disse to funksjonene. Claude får tall, ingen navn eller adresser.
create or replace function public.claude_review_data() returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select d.hub_id, d.ieee, (d.state->>'setpoint')::float as setpoint,
      round(avg(r.temp)::numeric, 1) as temp, round(avg(r.outdoor)::numeric, 1) as outdoor,
      round(avg(case when r.heating then 1 else 0 end)::numeric, 2) as heating,
      count(*) as readings, count(distinct r.at::date) as days
    from public.devices d
    join public.hubs b on b.id = d.hub_id
    join public.homes h on h.id = b.home_id
    join public.readings r on r.hub_id = d.hub_id and r.ieee = d.ieee
    where (h.admin_access or h.owner in (select user_id from public.admins))
      and r.at > now() - interval '7 days' and d.state->>'setpoint' is not null
    group by d.hub_id, d.ieee, d.state
  ) x
$$;

-- Tar imot [{"hub_id","ieee","value","reason"}]. Alt utenfor grensene forkastes. Ingenting sendes til huben her.
create or replace function public.claude_review_submit(items jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare s jsonb; cur float; v float; n int := 0;
begin
  for s in select * from jsonb_array_elements(items) loop
    select (x->>'setpoint')::float into cur from jsonb_array_elements(public.claude_review_data()) x
      where x->>'hub_id' = s->>'hub_id' and x->>'ieee' = s->>'ieee';
    v := (s->>'value')::float;
    continue when cur is null or v is null or v < 5 or v > 30 or abs(v - cur) > 1 or v = cur;
    update public.suggestions set status = 'avvist' where hub_id = s->>'hub_id' and ieee = s->>'ieee' and status = 'venter';
    insert into public.suggestions(hub_id, ieee, value, reason, source)
      values (s->>'hub_id', s->>'ieee', v, left(coalesce(s->>'reason', ''), 200), 'claude');
    n := n + 1;
  end loop;
  insert into public.audit(actor, action, detail) values ('claude', 'gjennomgang', jsonb_build_object('forslag', n));
  return n;
end $$;
revoke all on function public.claude_review_data() from public, anon, authenticated;
revoke all on function public.claude_review_submit(jsonb) from public, anon, authenticated;
