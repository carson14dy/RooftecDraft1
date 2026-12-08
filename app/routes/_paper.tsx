import { Outlet } from "react-router";

// The paper and public layout (A8a; plan 1.1, tree 3): the layout of the pages a customer or a signed-out visitor
// reads, the sign-in pages, the customer document and the customer's link page. It draws no office shell, loads
// neither shell.css nor kit.css (their element-wide rules are the office's), reads no viewer (the people on these
// pages are not signed in, or are the customer) and loads no Motion. The root already gives it the design's two
// typefaces and its colour tokens, which is all a paper page needs besides its own page sheet; a page that is moved
// here brings that sheet (app/styles/pages/<File>.css) in its own route's links, as the screen tasks of the office do.
//
// No paper page is replaced yet (A8a: no production address changes): sign in and set password stay the old screens
// until A13, the link page until A34, and the document has no production address before its own task. So this tree
// holds none, as the office layout did after A4 (routes/_office.tsx).
export default function Paper() {
  return <Outlet />;
}
