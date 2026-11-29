import { useEffect, useState } from 'react';

import { DesktopStudioApp } from './components/v2/DesktopStudioApp';
import { MobileInstrumentApp } from './components/v2/MobileInstrumentApp';
import { useFieldAtlasStore } from './hooks/useFieldAtlasStore';

const MOBILE_BREAKPOINT_PX = 900;

function readIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < MOBILE_BREAKPOINT_PX;
}

export default function App() {
  const store = useFieldAtlasStore();
  const [isMobile, setIsMobile] = useState(readIsMobile);

  useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT_PX - 1}px)`);
    const onChange = () => setIsMobile(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return (
    <>
      {store.toast ? (
        <div role="status" aria-live="polite" className="v2-toast">
          <span
            className={`v2-led ${
              store.toast.tone === 'err'
                ? 'is-rec'
                : store.toast.tone === 'warn'
                  ? 'is-warn'
                  : 'is-ok'
            }`}
          />
          <span>{store.toast.text}</span>
        </div>
      ) : null}

      {isMobile ? (
        <MobileInstrumentApp store={store} />
      ) : (
        <DesktopStudioApp store={store} />
      )}
    </>
  );
}
