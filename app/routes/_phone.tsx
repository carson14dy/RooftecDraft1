import { Outlet } from "react-router";

// The phone layout (A8b; plan 1.1, tree 2): the layout of the crew phone, the sales phone and the canvass phone. The plan
// says only "No shell" for it, so it draws no office shell, reads no viewer (each phone page reads its own person) and
// loads no Motion. It loads no style sheet yet either, which is this task's choice and not the plan's: the phone pages
// use the kit's sheets and their own page sheets (app/styles/pages/<File>.css), and the task that moves the first phone
// page in (A39, the crew phone) decides what this layout loads, as the screen tasks of the office do.
//
// No phone page is replaced yet (A8b: no production address changes): /crew stays the old screen until A39, and the sales
// and canvass phones have no production address before A40 and A42. So this tree holds none, as the office layout did
// after A4 (routes/_office.tsx) and the paper layout did after A8a (routes/_paper.tsx).
export default function Phone() {
  return <Outlet />;
}
