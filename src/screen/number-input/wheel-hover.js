export const WHEEL_HOVER_DELAY = 200;

// A timestamp is enough: no timer or animation loop is needed while hovering.
export function createWheelHoverGate(now = () => performance.now()) {
  let target = null,
    enteredAt = 0;
  function enter(next) {
    if (next === target) return;
    target = next;
    enteredAt = now();
  }
  return {
    enter,
    leave(previous, next) {
      if (target === previous) enter(next);
    },
    ready(input) {
      if (input !== target) {
        enter(input);
        return false;
      }
      return Boolean(input) && now() - enteredAt >= WHEEL_HOVER_DELAY;
    },
    replace(previous, next) {
      if (target === previous) target = next;
    },
    clear() {
      target = null;
      enteredAt = 0;
    }
  };
}

// Cancel native value changes during the delay, while preserving scrolling of
// the surrounding panel even when a number field or select has keyboard focus.
export function scrollWheelParent(input, event) {
  const doc = input.ownerDocument,
    win = doc.defaultView;
  let remainingX = event.deltaX,
    remainingY = event.deltaY;
  const line = Number.parseFloat(win.getComputedStyle(input).lineHeight) || 16;
  if (event.deltaMode === 1) {
    remainingX *= line;
    remainingY *= line;
  } else if (event.deltaMode === 2) {
    remainingX *= win.innerWidth;
    remainingY *= win.innerHeight;
  }
  for (let parent = input.parentElement; parent; parent = parent.parentElement) {
    const style = win.getComputedStyle(parent),
      root = parent === doc.scrollingElement;
    const x = parent.scrollLeft,
      y = parent.scrollTop;
    if (root || /auto|scroll|overlay/.test(style.overflowX)) parent.scrollLeft += remainingX;
    if (root || /auto|scroll|overlay/.test(style.overflowY)) parent.scrollTop += remainingY;
    remainingX -= parent.scrollLeft - x;
    remainingY -= parent.scrollTop - y;
    if (!remainingX && !remainingY) break;
  }
}
