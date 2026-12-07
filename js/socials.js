// The profile row nests Last.fm, stats.fm and Letterboxd behind a "more" button.
// Both rows share one grid cell; the hidden one is inert so it stays out of the tab order.
export function initSocials(nav) {
  const main = nav?.querySelector(".nav-main");
  const logs = nav?.querySelector(".nav-logs");
  const more = main?.querySelector(".nav-more");
  const back = logs?.querySelector(".nav-back");
  if (!main || !logs || !more || !back) return null;

  const set = open => {
    main.toggleAttribute("inert", open);
    logs.toggleAttribute("inert", !open);
    more.setAttribute("aria-expanded", String(open));
    (open ? back : more).focus({ preventScroll: true });
  };

  more.addEventListener("click", () => set(true));
  back.addEventListener("click", () => set(false));
  logs.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    set(false);
  });
  return { open: () => set(true), close: () => set(false) };
}
