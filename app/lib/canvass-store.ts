/**
 * The canvass phone's offline store (A42c T2): its own IndexedDB database (`rooftec-canvass`, so the crew's `rooftec` database keeps its version)
 * behind a small interface, with an in-memory version for unit tests.
 *
 * Only what the offline rule allows is kept (docs/spec/permissions.md:62): the doors snapshot holds door ids, points, latest status, a Do-not-knock
 * flag and the site address, the server time, the licence dates, and the viewer's membership id, name, role and the company's time zone. Door
 * history, Do-not-knock reasons, member names and every owner field are never written, whatever the server answer carries. The outbox and held
 * items are what the person did on the phone. Every item and the snapshot carry the membership id they were made under.
 */

export interface StoredDoor {
  id: string;
  lat: number;
  lng: number;
  status: string | null;
  dnk: boolean;
  address: string | null;
}

export interface StoredDoors {
  asOf: string;
  me: { membershipId: string; name: string; role: string; timeZone: string };
  licence: { onFile: boolean; expiresOn: string | null };
  doors: StoredDoor[];
  dnk: { ids: string[]; points: Array<{ id: string; lat: number; lng: number }> };
}

/** A door result waiting to be sent. `body` is the exact POST text, built once, so every resend is byte-for-byte the same. */
export interface OutboxItem {
  id: string; // the idempotency key
  seq: number; // arrival order in this store
  membershipId: string;
  buildingId: string;
  status: string;
  dnk: boolean;
  body: string;
  queuedAt: string;
  attempts: number;
  nextTryAt: string | null;
}

/** A result the server refused: kept with its error code and the server's words, never counted as sent. */
export interface HeldItem {
  id: string;
  membershipId: string;
  buildingId: string;
  status: string;
  body: string;
  code: string;
  message: string;
  heldAt: string;
}

export interface CanvassStore {
  getDoors(): Promise<StoredDoors | null>;
  /** Writes only the allow-listed fields of a /api/canvass/phone answer. Throws when the answer has no member or time. */
  saveDoors(answer: unknown): Promise<StoredDoors>;
  /** Sign-out and revoked access. */
  clearDoors(): Promise<void>;
  listOutbox(): Promise<OutboxItem[]>; // oldest first
  addOutbox(item: Omit<OutboxItem, "seq">): Promise<OutboxItem>;
  updateOutbox(id: string, patch: Partial<Pick<OutboxItem, "attempts" | "nextTryAt">>): Promise<void>;
  removeOutbox(id: string): Promise<void>;
  listHeld(): Promise<HeldItem[]>;
  addHeld(item: HeldItem): Promise<void>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The allow-list: copies exactly these keys from a server answer and nothing else. Pure. */
export function pickDoors(answer: unknown): StoredDoors {
  if (!isObj(answer) || !isObj(answer.me)) throw new Error("Not a canvass phone answer.");
  const me = answer.me;
  const membershipId = str(me.membershipId);
  const asOf = str(answer.asOf);
  if (!membershipId || !asOf) throw new Error("Not a canvass phone answer.");
  const lic = isObj(me.licence) ? me.licence : {};
  const doors: StoredDoor[] = [];
  for (const d of Array.isArray(answer.doors) ? answer.doors : []) {
    if (!isObj(d)) continue;
    const id = str(d.id);
    const lat = num(d.lat);
    const lng = num(d.lng);
    if (!id || lat === null || lng === null) continue;
    doors.push({ id, lat, lng, status: str(d.status), dnk: d.dnk === true, address: str(d.address) });
  }
  const dnkIn = isObj(answer.dnk) ? answer.dnk : {};
  const ids = (Array.isArray(dnkIn.ids) ? dnkIn.ids : []).filter((x): x is string => typeof x === "string");
  const points: StoredDoors["dnk"]["points"] = [];
  for (const p of Array.isArray(dnkIn.points) ? dnkIn.points : []) {
    if (!isObj(p)) continue;
    const id = str(p.id);
    const lat = num(p.lat);
    const lng = num(p.lng);
    if (id && lat !== null && lng !== null) points.push({ id, lat, lng });
  }
  return {
    asOf,
    me: { membershipId, name: str(me.name) ?? "", role: str(me.role) ?? "", timeZone: str(me.timeZone) ?? "" },
    licence: { onFile: lic.onFile === true, expiresOn: str(lic.expiresOn) },
    doors,
    dnk: { ids, points },
  };
}

export function createMemoryCanvassStore(): CanvassStore {
  let doors: StoredDoors | null = null;
  let outbox: OutboxItem[] = [];
  let held: HeldItem[] = [];
  let seq = 0;
  return {
    getDoors: async () => (doors ? structuredClone(doors) : null),
    saveDoors: async (answer) => {
      doors = pickDoors(answer);
      return structuredClone(doors);
    },
    clearDoors: async () => {
      doors = null;
    },
    listOutbox: async () => outbox.map((i) => ({ ...i })),
    addOutbox: async (item) => {
      const full = { ...item, seq: ++seq };
      outbox.push(full);
      return { ...full };
    },
    updateOutbox: async (id, patch) => {
      outbox = outbox.map((i) => (i.id === id ? { ...i, ...patch } : i));
    },
    removeOutbox: async (id) => {
      outbox = outbox.filter((i) => i.id !== id);
    },
    listHeld: async () => held.map((i) => ({ ...i })),
    addHeld: async (item) => {
      held = [...held.filter((h) => h.id !== item.id), { ...item }];
    },
  };
}

const DB_NAME = "rooftec-canvass";
const DB_VERSION = 1;

const done = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

/** The real store, in the browser's IndexedDB. Exercised by Playwright, as photo-store.ts is. */
export function createIndexedDbCanvassStore(): CanvassStore {
  let opened: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("doors")) db.createObjectStore("doors");
        if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "id" });
        if (!db.objectStoreNames.contains("held")) db.createObjectStore("held", { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        opened = null;
        reject(req.error);
      };
    });
    return opened;
  };
  const sorted = (items: OutboxItem[]) => items.sort((a, b) => a.seq - b.seq);
  return {
    async getDoors() {
      const db = await open();
      return ((await done(db.transaction("doors").objectStore("doors").get("doors"))) as StoredDoors | undefined) ?? null;
    },
    async saveDoors(answer) {
      const picked = pickDoors(answer);
      const tx = (await open()).transaction("doors", "readwrite");
      tx.objectStore("doors").put(picked, "doors");
      await finished(tx);
      return picked;
    },
    async clearDoors() {
      const tx = (await open()).transaction("doors", "readwrite");
      tx.objectStore("doors").clear();
      await finished(tx);
    },
    async listOutbox() {
      const db = await open();
      return sorted((await done(db.transaction("outbox").objectStore("outbox").getAll())) as OutboxItem[]);
    },
    async addOutbox(item) {
      const tx = (await open()).transaction("outbox", "readwrite");
      const store = tx.objectStore("outbox");
      const all = (await done(store.getAll())) as OutboxItem[];
      const full: OutboxItem = { ...item, seq: all.reduce((m, i) => Math.max(m, i.seq), 0) + 1 };
      store.put(full);
      await finished(tx);
      return full;
    },
    async updateOutbox(id, patch) {
      const tx = (await open()).transaction("outbox", "readwrite");
      const store = tx.objectStore("outbox");
      const cur = (await done(store.get(id))) as OutboxItem | undefined;
      if (cur) store.put({ ...cur, ...patch });
      await finished(tx);
    },
    async removeOutbox(id) {
      const tx = (await open()).transaction("outbox", "readwrite");
      tx.objectStore("outbox").delete(id);
      await finished(tx);
    },
    async listHeld() {
      const db = await open();
      return (await done(db.transaction("held").objectStore("held").getAll())) as HeldItem[];
    },
    async addHeld(item) {
      const tx = (await open()).transaction("held", "readwrite");
      tx.objectStore("held").put(item);
      await finished(tx);
    },
  };
}
