// The document page's data (A32 T2): one read, GET /api/documents/:id (server/documents.ts; the contract is docs/briefs/a32-document-screen.md). The answer is one of
// five: the document, a refusal with its reason (403, nothing else in the body), "not on file" (404), still loading, or "could not be read" (a network failure or a 5xx:
// that is not a "not on file" claim). The page draws the paper from `pages`, the lines read back from the file the fingerprint covers; it never frames the PDF.
import { useCallback, useEffect, useState } from "react";

/** The one-document answer (200). `pages` is null when the file is not the app's own text PDF (`downloadOnly`). */
export interface DocumentBody {
  id: string;
  kind: string;
  title: string;
  jobNumber: string | null;
  projectId: string | null;
  createdAt: string;
  /** A stored kind has its bytes and a stored fingerprint; the pick list and the inspection report are printed on request (no chip, no fingerprint). */
  stored: boolean;
  /** Null for the General contractor and for on-request kinds. */
  fingerprint: { short: string; full: string } | null;
  /** The file route: `/api/documents/<id>/file`. */
  file: string;
  downloadOnly: boolean;
  pages: string[][] | null;
  /** The server's answer on Send by email and by text: false until the send sheet exists (open item). */
  may: { send: boolean };
}

export type RefusalReason = "gc" | "owner" | "own";

export type DocData = "loading" | "none" | "error" | { refused: RefusalReason } | { doc: DocumentBody };

export const LOADING: DocData = "loading";

const isLines = (p: unknown): p is string[][] => Array.isArray(p) && p.every((page) => Array.isArray(page) && page.every((l) => typeof l === "string"));

/** What the server's answer means to the page. Pure: the hook below reads the response, this decides. */
export function dataOf(status: number, body: unknown): DocData {
  const b = (body ?? {}) as Record<string, unknown>;
  if (status === 404) return "none";
  if (status === 403) return b.error === "refused" && (b.reason === "gc" || b.reason === "owner" || b.reason === "own") ? { refused: b.reason } : "error";
  const d = b.document as Partial<DocumentBody> | undefined;
  if (status !== 200 || !d || typeof d.id !== "string" || typeof d.title !== "string" || typeof d.file !== "string") return "error";
  if (!d.downloadOnly && !isLines(d.pages)) return "error";
  return {
    doc: {
      id: d.id,
      kind: String(d.kind ?? ""),
      title: d.title,
      jobNumber: typeof d.jobNumber === "string" ? d.jobNumber : d.jobNumber == null ? null : String(d.jobNumber),
      projectId: typeof d.projectId === "string" ? d.projectId : null,
      createdAt: String(d.createdAt ?? ""),
      stored: d.stored === true,
      fingerprint: d.fingerprint && typeof d.fingerprint.full === "string" ? { short: String(d.fingerprint.short ?? ""), full: d.fingerprint.full } : null,
      file: d.file,
      downloadOnly: d.downloadOnly === true,
      pages: d.downloadOnly ? null : (d.pages as string[][]),
      may: { send: d.may?.send === true },
    },
  };
}

/** Reads the document once the page has mounted (so the first client render is the server's), and again on `reload`. */
export function useDocumentData(id: string): { data: DocData; reload: () => void } {
  const [data, setData] = useState<DocData>(LOADING);
  const [n, setN] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    setData(LOADING);
    void (async () => {
      try {
        const res = await fetch(`/api/documents/${encodeURIComponent(id)}`, { credentials: "same-origin", headers: { accept: "application/json" }, signal: ctl.signal });
        const text = await res.text();
        let body: unknown = null;
        try {
          body = text ? JSON.parse(text) : null;
        } catch {
          body = null;
        }
        if (!ctl.signal.aborted) setData(dataOf(res.status, body));
      } catch {
        if (!ctl.signal.aborted) setData("error");
      }
    })();
    return () => ctl.abort();
  }, [id, n]);
  return { data, reload: useCallback(() => setN((x) => x + 1), []) };
}
