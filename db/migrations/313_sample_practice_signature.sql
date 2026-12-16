-- 313: a sample job can be signed IN PERSON as a practice (docs/briefs/sample2-practice-sign.md).
-- Carson, 2026-12-16: "Yes, practice only (Recommended)": a sample job can be signed in person as a practice signature labelled SAMPLE. It never
-- counts as a real executed agreement, never sends anything outward, and is removed with the sample.
--   * 310's sample_no_send refuses every delivery row past draft for a sample job. A signature needs a sent hand-over of the agreement to that signer
--     (signatureCheck), and execution queues one executed copy per signer, so a sample job could not be signed or executed.
--   * The way through is narrow. A delivery row past draft is let through for a sample job only when ALL hold: the channel is 'in_person' (a paper
--     handed across a table: no link, no address, no number), the capability mode is 'manual', no link is attached, the purpose is 'agreement' (the
--     hand-over the signature needs) or 'executed_copy' (the copy that follows execution), and the status is 'queued', 'sent', 'suppressed' or 'failed'
--     (never 'handed', which is the electronic step; a suppressed or failed row is the handoff recheck's own outcome and sends nothing). Email and text deliveries, every signed link, every review request and every other purpose stay refused.
--   * An UPDATE is held to the same test on the row it produces, and the channel cannot be changed by an update, so a row cannot be inserted
--     as in person and turned into an electronic send (delivery_guard keeps the channel fixed; the test below proves it).
-- Rewritten from its stored definition (the 112 pattern), the edit counted.

create function sample_sub313(p_fn regprocedure, p_from text, p_to text, p_expected integer default 1) returns void
  language plpgsql
  as $$
declare
  def text := pg_get_functiondef(p_fn);
  n integer := (length(def) - length(replace(def, p_from, ''))) / length(p_from);
begin
  if n <> p_expected then
    raise exception 'sample_sub313: % matches % place(s), expected %: %', p_fn, n, p_expected, p_from;
  end if;
  execute replace(def, p_from, p_to);
end
$$;

select sample_sub313('sample_no_send()'::regprocedure,
  E'      return new;\n    end if;\n  end if;',
  E'      return new;\n    end if;\n    -- The practice signature (313): a paper handed in person, nothing that leaves the app.\n    if new.channel = ''in_person'' and new.capability_mode = ''manual'' and new.link_id is null\n       and new.purpose in (''agreement'', ''executed_copy'') and new.status in (''queued'', ''sent'', ''suppressed'', ''failed'') then\n      return new;\n    end if;\n  end if;');
drop function sample_sub313(regprocedure, text, text, integer);
