/**
 * BrassLock: the page menu on narrow screens.
 *
 * Under 960 pixels the links to the story fold behind a Menu button. The button says whether
 * the menu is open, and Escape, a click outside, or picking a link closes it. The CSS folds the
 * links only when scripting is on, so without JavaScript the button stays hidden and the links
 * wrap onto their own row under the masthead.
 */

/**
 * Adds the Menu button's behavior to a masthead that holds it and the page's links.
 * @param narrow the media query under which the CSS folds the links
 */
export function startMenu(header: HTMLElement, narrow: string): void {
  const button = header.querySelector<HTMLButtonElement>("[data-menu]");
  const nav = header.querySelector<HTMLElement>("nav");
  if (!button || !nav) return;

  const setOpen = (open: boolean, focus = false): void => {
    header.classList.toggle("menu-open", open);
    button.setAttribute("aria-expanded", String(open));
    if (open && focus) nav.querySelector("a")?.focus();
    if (!open && focus) button.focus();
  };

  button.addEventListener("click", () =>
    setOpen(button.getAttribute("aria-expanded") !== "true", true),
  );
  nav.addEventListener("click", (event) => {
    if ((event.target as Element).closest("a")) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && header.classList.contains("menu-open"))
      setOpen(false, true);
  });
  document.addEventListener("click", (event) => {
    if (!header.contains(event.target as Node)) setOpen(false);
  });
  // A menu left open on a phone turned sideways would stay open on the wide layout.
  matchMedia(narrow).addEventListener("change", () => setOpen(false));
}
