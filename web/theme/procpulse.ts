import {defineTheme} from '@astryxdesign/core/theme';
import {neutralTheme} from '@astryxdesign/theme-neutral';

const FALLBACKS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** After a change here: npx astryx theme build web/theme/procpulse.ts */
export const procpulseTheme = defineTheme({
  name: 'procpulse',
  extends: neutralTheme,
  // Its digits can share one width, so live numbers stay put and columns line up. Poppins' cannot.
  typography: {
    // Its letters are wide, so 14px reads like 15px in most fonts; small steps keep headings from shouting over the data.
    scale: {base: 14, ratio: 1.15},
    body: {family: 'Plus Jakarta Sans', fallbacks: FALLBACKS},
    heading: {family: 'Plus Jakarta Sans', fallbacks: FALLBACKS, weights: {3: 'bold', 4: 'bold'}},
  },
  // The bar at the top of a phone is a side-nav too.
  components: {'side-nav': {base: {width: '224px'}, 'mode:topbar': {width: '100%'}}},
  adaptations: {
    rules: [
      // 16px because phones zoom in on smaller inputs; controls have to be big enough for a finger.
      {when: {pointer: 'coarse', width: {below: 'lg'}}, value: {typography: {scale: {base: 16, ratio: 1.125}}, tokens: {'--size-element-sm': '40px', '--size-element-md': '44px', '--size-element-lg': '48px'}}},
    ],
  },
});
