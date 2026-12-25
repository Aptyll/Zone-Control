/** What a slow turn of a real wheel sends on a Mac, which speeds wheels up. Trackpads there send whole numbers. */
const MAC_NOTCH = 4.000244140625;

/**
 * How many notches of a mouse wheel an event is worth, positive to zoom in. Every system reports another number for one
 * notch, and a trackpad sends dozens of small steps where a wheel sends one, so counting events does not work.
 */
export function wheelNotches(e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; shiftKey: boolean }): number {
  const turned = e.deltaY || (e.shiftKey ? e.deltaX : 0); // with Shift most browsers scroll sideways, but whoever plans a long way needs to zoom out
  const px = turned * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 100 : 1); // lines (Firefox), pages, pixels
  const size = Math.abs(px);
  const mac = size / MAC_NOTCH;
  let n = size / 100;
  if (size && !Number.isInteger(px) && Math.abs(mac - Math.round(mac)) < 1e-6) n = Math.max(1, n);
  else if (e.ctrlKey && size < 50) n = size / 10; // two fingers pinching on a trackpad arrive as Ctrl + tiny steps
  return -Math.sign(px) * Math.min(3, n);
}
