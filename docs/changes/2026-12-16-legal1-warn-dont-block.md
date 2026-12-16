## 2026-12-16: legal 1, legal stops warn with Acknowledge (agreement area)

Task record: [docs/tasks/legal1-warn-dont-block.md](../tasks/legal1-warn-dont-block.md). Branch `claude/legal1-warn-dont-block`. Brief: [docs/briefs/legal1-warn-dont-block.md](../briefs/legal1-warn-dont-block.md). Builds on the shared block, PR #306 ([2026-12-16-legal1-ack-block.md](2026-12-16-legal1-ack-block.md)).

### Why
- Carson, 2026-12-16: "We don't need legal rules. It's just a personal use private app"; chose "Warn, don't block".
- Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; "Keep the exceptions" (sign-in security; signed or accepted versions never overwritten; an impossible action warns with what to add).

### What changed
- **Montana and other unknown-rule-set jobs** are prepared, signed, executed and moved on. Prepare and execute ask the Owner to acknowledge "Montana rules not set: cancellation dates aren't tracked for this job." The agreement freezes its rule set (`agreement.rule_set`, migration 340). The state window reads "not set" (never South Dakota's 72 hours, never a made-up Montana day count), no storm-damage notice is required, and the federal window (CLK-4, CLK-5, 16 CFR 429) is counted and shown as "Federal rule only: the customer may cancel until …".
- **The Owner override of the order hold** no longer waits: open windows, a missing oral notice or a missing signer acknowledgment are warnings to acknowledge (migration 342 accepts the override only with the matching acknowledgement row). The computed release and every clock are unchanged. South Dakota and Montana jobs alike.
- **A Spanish paper** executes after the Owner acknowledges that the Spanish wording is not lawyer-approved; its links, deliveries and executed-copy hand-offs stay refused (nothing sends that did not before).
- **Screens:** the agreement tab shows each warning with Acknowledge, then "Acknowledged by {name}, {date}"; Prepare is always offered; the clocks card shows the state line ("not set") and the federal line; the override sheet runs through the acknowledge flow. English and Spanish.
- **Kept as stops:** `required_fields` at prepare, `time_zone_mismatch`, `rule_set_changed`, `rules_pack_changed`, the consent and send stops.
- **Sample job:** its agreement step reads "ready_to_prepare" (the rule set no longer stops it); its no-send rules are unchanged, so it still cannot execute (open item).
- **Export:** includes `agreement.rule_set`.
- **Spec:** `docs/spec/data-model.md` (the rule), `docs/spec/acknowledge.md` (the converted keys), `docs/spec/constants.md` (the Montana paragraph).

### Checks
See the task record. CI decides the pixel and canvas gates (no reference was re-made).
