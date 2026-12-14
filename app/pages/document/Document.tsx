// The Document page (A32 T2): the generated Document board (app/ui/generated/Document.tsx, bare: no office frame) drawn from the page bag (./bag.ts) on the server's one-document
// answer (./data.ts). The paper is the stored file's own lines, never a PDF frame (every response is X-Frame-Options: DENY). Download and Print open the file route in its own tab.
// Toasts and the left-off popover are this page's own: the board's popups block draws the toast from the popup manager's store, the popover from the bag.
import { useCallback, useEffect, useMemo, useState } from "react";

import { useNavigate } from "react-router";

import type { MemberRole } from "../../lib/viewer";
import { useOfficePopups } from "../../shell/popups/usePopups";
import { useShellWords } from "../../shell/words";
import Board from "../../ui/generated/Document";
import type { Language } from "../../lib/people";
import { type Actions, documentBag, NO_UI, type UiState } from "./bag";
import { useDocumentData } from "./data";
import { t } from "./words";

export function DocumentPage({ id, from, role, language, companyId }: { id: string; from: string | null; role: MemberRole; language: Language; companyId: string }) {
  const { data } = useDocumentData(id);
  const navigate = useNavigate();
  const { m } = useOfficePopups(id);
  m.opts = { keysOn: () => false };
  useShellWords(language, companyId);
  const [ui, setUi] = useState<UiState>(NO_UI);
  const [opener, setOpener] = useState<HTMLElement | null>(null);

  const closeLeft = useCallback(() => {
    setUi((u) => ({ ...u, leftOpen: false }));
    if (opener && document.contains(opener)) setTimeout(() => opener.focus(), 0);
  }, [opener]);
  const act: Actions = useMemo(
    () => ({
      open: (file) => void window.open(file, "_blank", "noopener"),
      copyFingerprint: (full) => {
        try {
          const done = navigator.clipboard?.writeText(full);
          if (done && done.catch) done.catch(() => {});
        } catch {
          // the clipboard refused: the toast still says what the button does
        }
        m.toast.show(t("Copied"));
      },
      toggleLeft: (e) => {
        const el = (e as { currentTarget?: HTMLElement } | null)?.currentTarget ?? null;
        setOpener(el);
        setUi((u) => {
          if (u.leftOpen || !el) return { leftOpen: false, anchor: "" };
          const r = el.getBoundingClientRect();
          return { leftOpen: true, anchor: `position:fixed;top:${Math.round(r.bottom + 4)}px;left:${Math.max(8, Math.round(Math.min(r.left, window.innerWidth - 340)))}px;width:320px;max-width:calc(100vw - 16px);z-index:60` };
        });
      },
      closeLeft,
      held: (sentence) => m.toast.show(sentence),
      go: (href) => navigate(href),
    }),
    [m, closeLeft, navigate],
  );

  // The popover closes on Escape or a press outside it, and takes focus when it opens.
  const open = ui.leftOpen;
  useEffect(() => {
    if (!open) return undefined;
    setTimeout(() => document.getElementById("pg-left")?.focus(), 0);
    const away = (e: MouseEvent) => {
      const el = e.target as Element | null;
      if (!el?.closest?.("#pg-left") && !el?.closest?.("[aria-controls='pg-left']")) closeLeft();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && closeLeft();
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, closeLeft]);

  const bag = { ...documentBag({ role, from, data, ui, act }), ...m.toast.values() };
  return <div data-sh-words style={{ display: "contents" }}>{Board(bag)}</div>;
}
