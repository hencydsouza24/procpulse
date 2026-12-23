import {defineTheme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral';

const FALLBACKS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** After a change here: npx astryx theme build web/theme/procpulse.ts */
export const procpulseTheme = defineTheme({
  name: 'procpulse',
  extends: neutralTheme,
  // Its digits can share one width, so live numbers stay put and columns line up. Poppins' cannot.
  typography: {
    scale: {base: 15, ratio: 1.2},
    body: {family: 'Plus Jakarta Sans', fallbacks: FALLBACKS},
    heading: {family: 'Plus Jakarta Sans', fallbacks: FALLBACKS, weights: {3: 'bold', 4: 'bold'}},
  },
  tokens: {'--size-element-sm': '32px', '--size-element-md': '36px', '--size-element-lg': '40px'},
  adaptations: {
    rules: [
      // Neutral already raises text to 16px here; controls have to be big enough for a finger too.
      {when: {pointer: 'coarse', width: {below: 'lg'}}, value: {tokens: {'--size-element-sm': '40px', '--size-element-md': '44px', '--size-element-lg': '48px'}}},
    ],
  },
});
