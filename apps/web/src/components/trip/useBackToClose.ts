import { useEffect, useRef } from 'react';

/**
 * The phone's back gesture closes an open sheet before it leaves the page. While any
 * sheet is open, one history entry (same address, marked) is on top; back pops it and
 * closes the newest sheet. A sheet closed another way removes the entry, unless the next
 * sheet opens right away (the actions sheet handing over to the position picker).
 */
const MARKER = 'trip-sheet';
const closers: Array<{ current: () => void }> = [];
let listening = false;

const onTop = () => (window.history.state as { sheet?: string } | null)?.sheet === MARKER;

function onPop() {
  if (onTop() || closers.length === 0) return;
  // The entry is gone: close the newest sheet; another one still open gets a new entry.
  closers[closers.length - 1].current();
  window.setTimeout(() => {
    if (closers.length > 0 && !onTop()) push();
  }, 0);
}

function push() {
  // Keep the router's own state in the entry (its key and index).
  window.history.pushState({ ...window.history.state, sheet: MARKER }, '');
}

export function useBackToClose(enabled: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!enabled) return;
    const closer = { current: () => closeRef.current() };
    closers.push(closer);
    if (!listening) {
      window.addEventListener('popstate', onPop);
      listening = true;
    }
    if (!onTop()) push();
    return () => {
      closers.splice(closers.indexOf(closer), 1);
      // After this commit: no sheet took over, so the entry goes (if it is still on top).
      window.setTimeout(() => {
        if (closers.length === 0 && onTop()) window.history.back();
      }, 0);
    };
  }, [enabled]);
}
