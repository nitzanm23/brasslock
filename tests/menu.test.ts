// @vitest-environment happy-dom
/** BrassLock: tests for the page menu on narrow screens (src/ui/menu.ts). */

import { beforeEach, describe, expect, it } from "vitest";
import { startMenu } from "../src/ui/menu";

function header(): HTMLElement {
  document.body.innerHTML = `
    <header class="masthead">
      <button type="button" data-menu aria-expanded="false" aria-controls="site-nav">Menu</button>
      <nav id="site-nav"><a href="#one">One</a><a href="#two">Two</a></nav>
    </header>
    <main><p>Page</p></main>`;
  const element = document.querySelector<HTMLElement>(".masthead")!;
  startMenu(element, "(max-width: 960px)");
  return element;
}

describe("the page menu", () => {
  let element: HTMLElement;
  let button: HTMLButtonElement;
  beforeEach(() => {
    element = header();
    button = element.querySelector("button")!;
  });

  it("starts closed", () => {
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(element.classList.contains("menu-open")).toBe(false);
  });

  it("opens on the button and moves focus to the first link", () => {
    button.click();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(element.classList.contains("menu-open")).toBe(true);
    expect(document.activeElement?.textContent).toBe("One");
  });

  it("closes on Escape, a link, or a click outside", () => {
    button.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
    button.click();
    element.querySelector<HTMLAnchorElement>("a")!.click();
    expect(element.classList.contains("menu-open")).toBe(false);
    button.click();
    document.querySelector("p")!.click();
    expect(element.classList.contains("menu-open")).toBe(false);
  });
});
