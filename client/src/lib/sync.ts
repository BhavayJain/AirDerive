import { useEffect, useRef } from 'react';

const EVENT = 'airdrive:changed';

/** Broadcast a library mutation so the sidebar storage meter and other views refresh. */
export function notifyChanged() {
  window.dispatchEvent(new Event(EVENT));
}

export function useLibraryChange(handler: () => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const listener = () => ref.current();
    window.addEventListener(EVENT, listener);
    return () => window.removeEventListener(EVENT, listener);
  }, []);
}
