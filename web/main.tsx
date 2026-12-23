import '@/lib/legacyHash.ts';
import {createRoot} from 'react-dom/client';
import {RouterProvider} from 'react-router/dom';
import {QueryClientProvider} from '@tanstack/react-query';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@/theme/fonts.css';
import '@/theme/procpulse.css';
import '@/theme/motion.css';
import {Theme} from '@astryxdesign/core/theme';
import {queryClient} from '@/api/client.ts';
import {meQuery} from '@/api/queries.ts';
import {router} from '@/router.tsx';
import {procpulseTheme} from '@/theme/procpulse.js';

// Asked while the page's code loads, not after it.
void queryClient.prefetchQuery(meQuery);

createRoot(document.getElementById('root')!).render(
  <Theme theme={procpulseTheme}>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </Theme>,
);
