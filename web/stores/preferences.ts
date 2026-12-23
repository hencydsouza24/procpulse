import {create} from 'zustand';
import {persist} from 'zustand/middleware';

type Preferences = {dismissedUpdate?: string; dismissUpdate: (version: string) => void};

/** Choices this browser remembers. */
export const usePreferences = create<Preferences>()(
  persist(set => ({dismissUpdate: version => set({dismissedUpdate: version})}), {name: 'procpulse', version: 1}),
);
