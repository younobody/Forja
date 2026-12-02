-- v30.36.0: FOTOS DE EVOLUCAO (frente/lado/costas, relaxado/contraido).
-- Tabela nova + 4 acoes do aluno (PIN): listarFotos e getFoto (api_get),
-- salvarFoto e removerFoto (api_post). A imagem fica no proprio banco como
-- data URL JPEG (o app comprime antes: ~1280 px, ~150-300 KB). Mesma postura
-- das outras tabelas: RLS sem policy (deny-all), acesso so pelas RPCs.
-- listarFotos devolve so a miniatura (thumb); a foto cheia vem por getFoto,
-- uma por vez, para o payload nao crescer com o historico.

create table if not exists fotos (
  pk bigserial primary key,
  aluno_id text not null,
  data date not null,
  pose text not null check (pose in ('frente', 'lado', 'costas')),
  tipo text not null check (tipo in ('relaxado', 'contraido')),
  obs text not null default '',
  imagem text not null,
  thumb text not null,
  criado_em timestamptz not null default now()
);
create index if not exists fotos_aluno_data on fotos (aluno_id, data);
alter table fotos enable row level security;
revoke all on table fotos from anon, authenticated;
revoke all on sequence fotos_pk_seq from anon, authenticated;

create or replace function public.f_listar_fotos(p_id text)
returns jsonb language sql stable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'pk', pk, 'data', to_char(data, 'YYYY-MM-DD'), 'pose', pose,
           'tipo', tipo, 'obs', obs, 'thumb', thumb)
         order by data, pk), '[]'::jsonb)
  from fotos where trim(aluno_id) = trim(coalesce(p_id, ''))
$$;

create or replace function public.f_get_foto(p_id text, p_pk text)
returns jsonb language sql stable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce((select jsonb_build_object('pk', pk, 'imagem', imagem)
                   from fotos
                   where trim(aluno_id) = trim(coalesce(p_id, ''))
                     and pk::text = trim(coalesce(p_pk, ''))),
                  jsonb_build_object('error', 'foto nao encontrada'))
$$;

create or replace function public.f_salvar_foto(body jsonb)
returns jsonb language plpgsql
set search_path to 'public', 'pg_temp'
as $$
declare
  v_data text := trim(coalesce(body->>'data', ''));
  v_img text := coalesce(body->>'imagem', '');
  v_th text := coalesce(body->>'thumb', '');
  v_pk bigint;
begin
  if v_data !~ '^\d{4}-\d{2}-\d{2}$' then return jsonb_build_object('error', 'data invalida'); end if;
  if coalesce(body->>'pose', '') not in ('frente', 'lado', 'costas') then return jsonb_build_object('error', 'pose invalida'); end if;
  if coalesce(body->>'tipo', '') not in ('relaxado', 'contraido') then return jsonb_build_object('error', 'tipo invalido'); end if;
  if left(v_img, 23) <> 'data:image/jpeg;base64,' or left(v_th, 23) <> 'data:image/jpeg;base64,' then
    return jsonb_build_object('error', 'imagem invalida');
  end if;
  if length(v_img) > 1200000 or length(v_th) > 80000 then return jsonb_build_object('error', 'limite: imagem grande demais'); end if;
  insert into fotos (aluno_id, data, pose, tipo, obs, imagem, thumb)
  values (trim(body->>'aluno_id'), v_data::date, body->>'pose', body->>'tipo',
          left(regexp_replace(coalesce(body->>'obs', ''), '[[:cntrl:]]', '', 'g'), 200), v_img, v_th)
  returning pk into v_pk;
  return jsonb_build_object('ok', true, 'pk', v_pk);
end $$;

create or replace function public.f_remover_foto(body jsonb)
returns jsonb language plpgsql
set search_path to 'public', 'pg_temp'
as $$
declare n int;
begin
  delete from fotos
  where trim(aluno_id) = trim(coalesce(body->>'aluno_id', ''))
    and pk::text = trim(coalesce(body->>'pk', ''));
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('error', 'foto nao encontrada'); end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.f_listar_fotos(text) from public, anon, authenticated;
revoke all on function public.f_get_foto(text, text) from public, anon, authenticated;
revoke all on function public.f_salvar_foto(jsonb) from public, anon, authenticated;
revoke all on function public.f_remover_foto(jsonb) from public, anon, authenticated;

-- limites: o teto geral de 64 KB por pedido nao serve para foto; salvarFoto
-- tem teto proprio (1,3 MB) e no maximo 30 fotos por aluno em 24 h.
create or replace function public.f_checar_limites_aluno(p jsonb)
 returns text
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  act text := p->>'action';
  v_aluno text := trim(coalesce(p->>'aluno_id', ''));
  v_goog boolean;
  v_lim int;
  v_corte text := to_char((now() - interval '24 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_novos int := 0;
  v_ja int := 0;
  r jsonb;
begin
  if act = 'salvarFoto' then
    if octet_length(p::text) > 1300000 then return 'limite: foto grande demais'; end if;
    select count(*) into v_ja from fotos where trim(aluno_id) = v_aluno and criado_em > now() - interval '24 hours';
    if v_ja >= 30 then return 'limite: fotos demais nas ultimas 24 h'; end if;
    return null;
  end if;

  if octet_length(p::text) > 65536 then return 'limite: pedido grande demais'; end if;

  if act in ('registro', 'registroBatch') then
    if act = 'registro' then
      if not f_limites_item(p) then return 'limite: texto grande demais'; end if;
      if not f_valores_item(p) then return 'limite: dia ou modalidade invalido'; end if;
      v_novos := 1;
    else
      if jsonb_typeof(coalesce(p->'registros', '[]'::jsonb)) <> 'array' then return 'limite: formato invalido'; end if;
      v_novos := jsonb_array_length(coalesce(p->'registros', '[]'::jsonb));
      if v_novos > 40 then return 'limite: lote grande demais'; end if;
      for r in select * from jsonb_array_elements(coalesce(p->'registros', '[]'::jsonb)) loop
        if not f_limites_item(r) then return 'limite: texto grande demais'; end if;
        if not f_valores_item(r) then return 'limite: dia ou modalidade invalido'; end if;
      end loop;
    end if;
    select exists (select 1 from alunos where trim(id) = v_aluno and google_sub is not null) into v_goog;
    v_lim := case when v_goog then 80 else 300 end;
    select count(*) into v_ja from registro where trim(aluno_id) = v_aluno and "timestamp" >= v_corte;
    if v_ja + v_novos > v_lim then return 'limite: registros demais nas ultimas 24 h'; end if;

  elsif act = 'removerRegistrosAlunoBatch' then
    if jsonb_typeof(coalesce(p->'timestamps', '[]'::jsonb)) = 'array' and jsonb_array_length(coalesce(p->'timestamps', '[]'::jsonb)) > 100 then
      return 'limite: lote grande demais';
    end if;

  elsif act in ('salvarPeso', 'salvarPerimetros') then
    if exists (select 1 from jsonb_each_text(p) e where length(e.value) > 200) then return 'limite: texto grande demais'; end if;
    if act = 'salvarPeso' then
      select count(*) into v_ja from peso where trim(aluno_id) = v_aluno and "timestamp" >= v_corte;
    else
      select count(*) into v_ja from perimetros where trim(aluno_id) = v_aluno and "timestamp" >= v_corte;
    end if;
    if v_ja >= 30 then return 'limite: medidas demais nas ultimas 24 h'; end if;
  end if;

  return null;
end $function$;

create or replace function public.api_get(payload jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  action text := payload->>'action';
  p jsonb;
begin
  if action = 'getAluno' then
    if not f_validar_aluno(payload->>'id', payload->>'pin') then
      perform pg_sleep(0.3);
      return jsonb_build_object('error', 'aluno/pin invalido');
    end if;
    p := f_aluno_payload(payload->>'id');
    if p is null then return jsonb_build_object('error', 'aluno nao encontrado'); end if;
    return p;
  elsif action in ('listarFotos', 'getFoto') then
    if not f_validar_aluno(payload->>'id', payload->>'pin') then
      perform pg_sleep(0.3);
      return jsonb_build_object('error', 'aluno/pin invalido');
    end if;
    if action = 'listarFotos' then
      return jsonb_build_object('fotos', f_listar_fotos(payload->>'id'));
    end if;
    return f_get_foto(payload->>'id', payload->>'pk');
  elsif action = 'getAdmin' then
    if not f_check_admin_key(payload->>'key') then
      perform pg_sleep(0.3);
      return jsonb_build_object('error', 'unauthorized');
    end if;
    return f_admin_payload();
  elsif action = 'feedMotivacional' then
    return f_feed_motivacional();
  elsif action = 'login' then
    return f_login(payload->>'codigo');
  elsif action = 'ping' then
    return jsonb_build_object('ok', true, 'time', f_now_iso(), 'backend', 'supabase-v1');
  end if;
  return jsonb_build_object('error', 'unknown action: ' || coalesce(action, 'undefined'));
exception when others then
  return jsonb_build_object('error', SQLERRM);
end $function$;

create or replace function public.api_post(payload jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  action text := payload->>'action';
  v_limite text;
begin
  if action in ('registro','registroBatch','removerRegistroAluno','removerRegistrosAlunoBatch','salvarPeso','salvarPerimetros','editarRegistroAluno','salvarFoto','removerFoto') then
    if not f_validar_aluno(payload->>'aluno_id', payload->>'pin') then
      perform pg_sleep(0.3);
      return jsonb_build_object('error', 'aluno/pin invalido');
    end if;
    v_limite := f_checar_limites_aluno(payload);
    if v_limite is not null then return jsonb_build_object('error', v_limite); end if;
    if action = 'registro' then return f_registro(payload); end if;
    if action = 'registroBatch' then return f_registro_batch(payload); end if;
    if action = 'removerRegistroAluno' then return f_remover_registro_aluno(payload); end if;
    if action = 'removerRegistrosAlunoBatch' then return f_remover_registros_aluno_batch(payload); end if;
    if action = 'salvarPeso' then return f_salvar_peso(payload); end if;
    if action = 'salvarPerimetros' then return f_salvar_perimetros(payload); end if;
    if action = 'editarRegistroAluno' then return f_editar_registro_core(payload); end if;
    if action = 'salvarFoto' then return f_salvar_foto(payload); end if;
    if action = 'removerFoto' then return f_remover_foto(payload); end if;
  end if;

  if not f_check_admin_key(payload->>'key') then
    perform pg_sleep(0.3);
    return jsonb_build_object('error', 'unauthorized');
  end if;

  if action = 'registroAdmin' then return f_registro_admin(payload); end if;
  if action = 'salvarPlano' then return f_salvar_plano(payload); end if;
  if action = 'salvarAluno' then return f_salvar_aluno(payload); end if;
  if action = 'importAluno' then return f_import_aluno(payload); end if;
  if action = 'removerAluno' then return f_remover_aluno(payload); end if;
  if action = 'removerRegistro' then return f_remover_registro(payload); end if;
  if action = 'removerRegistrosBatch' then return f_remover_registros_batch(payload); end if;
  if action = 'editarRegistro' then return f_editar_registro_core(payload); end if;

  return jsonb_build_object('error', 'unknown action: ' || coalesce(action, 'undefined'));
exception when others then
  return jsonb_build_object('error', SQLERRM);
end $function$;

-- Rollback: drop function f_listar_fotos(text), f_get_foto(text,text),
-- f_salvar_foto(jsonb), f_remover_foto(jsonb); drop table fotos; e recriar
-- api_get, api_post e f_checar_limites_aluno como em 20261102143559/20261117010000.
