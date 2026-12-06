import type { ReactNode } from 'react';

import type { IncomingShare } from './share';

/* No share sheet on the web preview. */
export function ShareProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function useIncomingShare(): { share: IncomingShare | null; clear: () => void } {
  return { share: null, clear: () => {} };
}
