/**
 * Native popovers live in the top layer rather than the scrolling surface.
 * Anchor to the actual button; keep a 6 px gap and an 8 px viewport inset.
 * Only observe an open menu: expanding the export list can change its side.
 */
export const vAttachedMenu = {
  mounted(panel, binding) {
    const trigger = panel.parentElement.querySelector(`[popovertarget="${panel.id}"]`);
    const preferTop = binding.arg === "top";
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
      panel.style.left = Math.max(8, Math.min(left, innerWidth - panel.offsetWidth - 8)) + "px";
      panel.style.top = (onTop ? anchor.top - 6 - panel.offsetHeight : anchor.bottom + 6) + "px";
    }
    const observer = new ResizeObserver(place);
    // The toggle event can arrive after the first paint of the top layer.
    panel.addEventListener("beforetoggle", event => {
      if (event.newState === "open") requestAnimationFrame(place);
    }, { signal });
    panel.addEventListener("toggle", () => {
      observer.disconnect();
      if (!panel.matches(":popover-open")) return;
      observer.observe(panel);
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
