import { Outlet } from "react-router";

// The paper and public layout (A8a; plan 1.1, tree 3): the layout of the pages a customer or a signed-out visitor
// reads, the sign-in pages, the customer document and the customer's link page. The plan says only "No shell" for it, so
// it draws no office shell, reads no viewer (the people on these pages are not signed in, or are the customer) and loads
// no Motion. It loads no style sheet yet either, which is this task's choice and not the plan's: the pages it will hold
// use the kit's paper sheet (a kit piece, plan 1.1), and the base rules of `.sv-btn` and `.sv-fld` and the element-wide
// rules (body, a, p, h1) are in shell.css, not kit.css (kit.css sets none on elements). So the task that moves the first
// page in (A13, Sign in) decides what the paper layout loads: shell.css, a split-out base sheet, or the page's own sheet
// (app/styles/pages/<File>.css) in its route's links, as the screen tasks of the office do.
//
// No paper page is replaced yet (A8a: no production address changes): sign in and set password stay the old screens
// until A13, the link page until A34, and the document has no production address before its own task. So this tree
// holds none, as the office layout did after A4 (routes/_office.tsx).
export default function Paper() {
  return <Outlet />;
}
