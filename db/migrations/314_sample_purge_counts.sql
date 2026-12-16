-- Sample 2f (docs/briefs/sample2-court-closeout.md): sample_purge() counts the rows it deleted with one jsonb_build_object call that takes two arguments per
-- table, and a function takes at most 100 arguments. A closed-out Sample Court home touches more than 50 tables, so Remove failed with "cannot pass more
-- than 100 arguments to a function". The counts are now joined from one-table objects (the same result). Nothing else in the function changes: its search
-- path, security definer and grants are kept by create or replace.
do $$
declare
  def text := pg_get_functiondef('sample_purge()'::regprocedure);
  old_text constant text := $old$|| ' select jsonb_build_object(' || string_agg(format('%L, (select count(*) from d%s)', t.tbl, t.n), ', ' order by t.n) || ')'$old$;
  new_text constant text := $new$|| ' select ' || string_agg(format('jsonb_build_object(%L, (select count(*) from d%s))', t.tbl, t.n), ' || ' order by t.n)$new$;
  n integer := (length(def) - length(replace(def, old_text, ''))) / length(old_text);
begin
  if n <> 1 then
    raise exception 'sample_purge counts: % match(es) of the counts line, expected 1', n;
  end if;
  execute replace(def, old_text, new_text);
end
$$;
