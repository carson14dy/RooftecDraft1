// K11, the popups (A5; listed in A6 with the kit): one popup at a time, Esc, the Close button and a click outside
// close it, focus goes back to the button that opened it, a sheet keeps Tab inside and asks "Discard what you typed?"
// before typing is lost, and a menu moves with the arrow keys. The office frame's popup manager does it for the shell's
// popups and the kit's alike (app/shell/popups/manager.ts), with the sheet's and the menu's keys (./Sheet.tsx,
// ./Menu.tsx) and the toast (./Toast.tsx, K13). This file is the kit's one door to them.
export { PopupManager, POPUP_IDS, popKey } from "../shell/popups/manager";
export { modalBox, scrollLock, trapTab } from "./Sheet";
export { focusMenu, menuKey } from "./Menu";
export { ToastCore, TOAST_MS } from "./Toast";
