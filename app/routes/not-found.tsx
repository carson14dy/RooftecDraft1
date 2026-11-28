import { data } from "react-router";

// Any address no screen has (A2): answered 404 inside the old-screens layout, so the page looks as it did before A2.
// The new layouts (A4) take this over with the design's own not-found state.
export function loader(): never {
  throw data(null, { status: 404, statusText: "Not Found" });
}

export default function NotFound() {
  return null;
}
