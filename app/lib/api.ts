/** JSON calls to the Rooftec API from the browser. The session cookie travels with every call. */
import { SAMPLE_NO_SEND } from "./sample-send";
import { offerLeavePreview } from "./view-as-retry";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The whole JSON body of the answer, for the fields beside error and message (a 409's `warnings`). */
  readonly body: Record<string, unknown> | null;
  constructor(status: number, code: string, message: string, body: Record<string, unknown> | null = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown, signal?: AbortSignal, keepalive?: boolean): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    ...(keepalive ? { keepalive: true } : {}),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!res.ok) {
    const code = data?.error ?? data?.code ?? "error";
    // Gates 3: the server keeps refusing a write while the Owner previews someone else; the screen offers to leave the preview and repeat it.
    if (res.status === 403 && code === "view_as_read_only") {
      offerLeavePreview({ message: data?.message ?? `Request failed (${res.status}).`, repeat: () => api(method, path, body, undefined, keepalive) });
    }
    throw new ApiError(res.status, code, res.status === 409 && code === "sample_no_send" ? SAMPLE_NO_SEND : data?.message ?? `Request failed (${res.status}).`, data && typeof data === "object" ? data : null);
  }
  return data as T;
}

/** True when fetch got no answer at all (offline, or the connection dropped): it rejects with a TypeError. */
export const noAnswer = (e: unknown): boolean => e instanceof TypeError;

/** Whether the browser says it is offline. */
export const offline = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false;

/** A new idempotency key for one create intent (invariant 4). */
export const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
