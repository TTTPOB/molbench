import { useLayoutEffect, useState } from 'react';

/** Settled mounts already measured their font; later loading cycles invalidate every script. */
export default function useFontVersion() {
  const [version, setVersion] = useState(0);
  const fonts = document.fonts, ready = fonts?.ready, status = fonts?.status;
  useLayoutEffect(() => {
    if (!fonts) return;
    const update = () => setVersion(value => value + 1);
    fonts.addEventListener('loadingdone', update);
    // A concurrent render can yield while a whole font-loading cycle finishes.
    if (fonts.ready !== ready || fonts.status !== status) update();
    return () => fonts.removeEventListener('loadingdone', update);
  }, [fonts, ready, status]);
  return version;
}
