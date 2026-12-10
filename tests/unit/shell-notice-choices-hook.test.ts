import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async () => (await import("./hook-driver")).fakeReact);
vi.mock("../../app/lib/api", () => ({ api: vi.fn() }));

import { api } from "../../app/lib/api";
import { useNoticeChoices } from "../../app/shell/notice-choices";
import { fakeReact, mountHook } from "./hook-driver";

// A50b B2 review: the choices are read when the Settings popup opens (not when it closes), and never for the Owner's seat, whose
// popup draws no notice rows.
const get = vi.mocked(api);
const answer = { choices: [{ kind: "material_delivery", on: true }] };
const flush = () => new Promise((r) => setTimeout(r, 0));

/** The hook with a popup the test opens and closes. */
function mount(seat: string) {
  let setOpen!: (o: string | null) => void;
  const h = mountHook(() => {
    const [open, set] = fakeReact.useState<string | null>(null);
    setOpen = set;
    return useNoticeChoices({ userId: "u", companyId: "c", seat }, open, false);
  });
  return { h, setOpen: (o: string | null) => setOpen(o) };
}

afterEach(() => get.mockReset());

describe("the shell's read of the person's notice choices", () => {
  it("reads once for the person, again each time the popup opens, and not when it closes", async () => {
    get.mockResolvedValue(answer);
    const { h, setOpen } = mount("sales");
    await flush();
    expect(get).toHaveBeenCalledTimes(1);
    expect(h.now).toEqual({ status: "ready", on: ["material_delivery"] });
    setOpen("P-08");
    await flush();
    expect(get).toHaveBeenCalledTimes(2);
    setOpen(null);
    await flush();
    expect(get).toHaveBeenCalledTimes(2);
    setOpen("P-08");
    await flush();
    expect(get).toHaveBeenCalledTimes(3);
    setOpen("P-01");
    await flush();
    expect(get).toHaveBeenCalledTimes(3);
    h.unmount();
  });

  it("makes no read for the Owner's seat, opened or not", async () => {
    get.mockResolvedValue(answer);
    const { h, setOpen } = mount("owner");
    setOpen("P-08");
    await flush();
    expect(get).not.toHaveBeenCalled();
    expect(h.now).toEqual({ status: "unread" });
    h.unmount();
  });
});
