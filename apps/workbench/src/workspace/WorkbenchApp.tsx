import React from 'react';
import { WorkbenchProvider } from './WorkbenchContext.tsx';
import WorkbenchShell from './WorkbenchShell.tsx';
import EnzymeCatalogProvider from '@molbench/ui/providers/EnzymeCatalogProvider';
import { warmCloningGraphEngine, disposeCloningGraphEngine } from '@molbench/ui/components/cloningGraphEngine';

export default function WorkbenchApp() {
  React.useEffect(() => {
    let idle: ReturnType<typeof requestIdleCallback> | undefined;
    const frame = requestAnimationFrame(() => {
      idle = requestIdleCallback(() => {
        // Foreground layout awaits the same rejected readiness and shows Retry.
        warmCloningGraphEngine().catch((error: unknown) => console.error('Graph layout Worker warmup failed', error));
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (idle !== undefined) cancelIdleCallback(idle);
      disposeCloningGraphEngine();
    };
  }, []);
  return <EnzymeCatalogProvider><WorkbenchProvider><WorkbenchShell /></WorkbenchProvider></EnzymeCatalogProvider>;
}
