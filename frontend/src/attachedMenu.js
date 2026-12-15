/**
 * Native popovers live in the top layer rather than the scrolling surface.
 * Anchor to the actual button; keep a 6 px gap and an 8 px viewport inset.
 * Position a nested popover next to its row, never inside the scroll box.
 */
export const vAttachedMenu = {
  mounted(panel, binding) {
    const trigger = panel.parentElement.querySelector(`[popovertarget="${panel.id}"]`);
    const preferTop = binding.arg === "top";
    const submenu = panel.querySelector(":scope > [popover]");
    const row = submenu && panel.querySelector(`[popovertarget="${submenu.id}"]`);
    const controller = new AbortController();
    const { signal } = controller;
    function place() {
      if (!panel.matches(":popover-open")) return;
      const anchor = trigger.getBoundingClientRect();
      if (!anchor.width || !anchor.height || anchor.bottom <= 0 || anchor.top >= innerHeight) {
        panel.hidePopover();
        return;
      }
      const above = anchor.top - 14;
      const below = innerHeight - anchor.bottom - 14;
      const height = panel.scrollHeight + 2;
      const onTop = preferTop ? above >= height || above > below : below < height && above > below;
      panel.style.maxHeight = Math.max(0, onTop ? above : below) + "px";
      const left = preferTop ? anchor.left : anchor.right - panel.offsetWidth;
      const side = submenu?.matches(":popover-open") ? submenu.offsetWidth + 4 : 0;
      // Near the right edge, shift the pair left just enough for the formats.
      const x = Math.max(8, Math.min(left, innerWidth - panel.offsetWidth - side - 8));
      panel.style.left = x + "px";
      panel.style.top = (onTop ? anchor.top - 6 - panel.offsetHeight : anchor.bottom + 6) + "px";
      if (!side) return;
      const bounds = panel.getBoundingClientRect();
      const entry = row.getBoundingClientRect();
      if (entry.bottom <= bounds.top || entry.top >= bounds.bottom) {
        submenu.hidePopover();
        return;
      }
      submenu.style.left = bounds.right + 4 + "px";
      submenu.style.top = Math.max(8, Math.min(entry.top - panel.clientTop - parseFloat(getComputedStyle(panel).paddingTop), innerHeight - submenu.offsetHeight - 8)) + "px";
    }
    const observer = new ResizeObserver(place);
    if (submenu) {
      submenu.addEventListener("beforetoggle", () => requestAnimationFrame(place), { signal });
      panel.addEventListener("scroll", place, { passive: true, signal });
    }
    // The toggle event can arrive after the first paint of the top layer.
    panel.addEventListener("beforetoggle", event => {
      if (event.newState === "open") requestAnimationFrame(place);
    }, { signal });
    panel.addEventListener("toggle", () => {
      observer.disconnect();
      if (!panel.matches(":popover-open")) return;
      observer.observe(panel);
      if (submenu) observer.observe(submenu);
      observer.observe(trigger);
      place();
    }, { signal });
    document.addEventListener("scroll", event => {
      if (event.target?.contains?.(trigger)) place();
    }, { capture: true, passive: true, signal });
    window.addEventListener("resize", place, { signal });
    panel.releaseAnchor = () => {
      controller.abort();
      observer.disconnect();
    };
  },
  unmounted(panel) {
    panel.releaseAnchor();
  },
};
