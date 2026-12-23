import {create} from 'zustand';

export type Question = {title: string; description: string; actionLabel: string; isDestructive?: boolean; onConfirm: () => unknown};

/** One confirm dialog for the whole app, shown by AppLayout. Ask before anything that interrupts or removes something. */
export const useConfirm = create<{question?: Question; ask: (question: Question) => void; close: () => void}>(set => ({
  ask: question => set({question}),
  close: () => set({question: undefined}),
}));
