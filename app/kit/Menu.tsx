// Menus (K11, A5): the shell's menus (P-02, P-03, P-04, P-07, P-09, P-21, P-22) and the kit's. The arrow keys, Home
// and End move between the items; Tab closes the menu; a menu takes focus on its checked item, or its first. Ported
// from the shell template's popup manager (shMenuKey and the menu part of shFocusIn). The markup is the template's.

/** A menu's keys: ↑ ↓ Home End move between its items; Tab closes it (`close`). For the menu's onKeyDown. */
export function menuKey(e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }, close: () => void): void {
  const box = e.currentTarget as HTMLElement | null;
  if (e.key === "Tab") {
    e.preventDefault();
    close();
    return;
  }
  if (!box || (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End")) return;
  const its = [...box.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
  if (!its.length) return;
  e.preventDefault();
  const at = its.indexOf(document.activeElement as HTMLElement);
  const n = its.length;
  its[e.key === "Home" ? 0 : e.key === "End" ? n - 1 : e.key === "ArrowDown" ? (at + 1) % n : at <= 0 ? n - 1 : at - 1]!.focus();
}

/** A menu opening: focus on its checked item, else its first. Returns false when `el` is not a menu. */
export function focusMenu(el: Element): boolean {
  if (el.getAttribute("role") !== "menu") return false;
  const it = el.querySelector<HTMLElement>('[role^="menuitem"][aria-checked="true"]') ?? el.querySelector<HTMLElement>('[role^="menuitem"]');
  it?.focus();
  return true;
}
