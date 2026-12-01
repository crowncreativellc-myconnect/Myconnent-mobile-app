import { create } from 'zustand';
import type { CircleInvite, CirclePerson } from '../lib/circleInvites';

/** An invite link the user opened (or pasted) before signing up. */
export interface PendingInvite {
  kind: 'token' | 'code';
  value: string;
  inviterName: string | null;
  inviteeName: string | null;
  inviteeEmail: string | null;
}

interface CircleState {
  /** The signed-in user's circle (everything except removed). */
  invites: CircleInvite[];
  isLoaded: boolean;
  /** People picked on "Pick your people", carried to "Send invites". */
  selection: CirclePerson[];
  /** Draft invite ids the "Send invites" screen should send. */
  idsToSend: string[];
  /** Set after onboarding finishes so Home shows "Your circle is started". */
  showStartedBanner: boolean;
  pendingInvite: PendingInvite | null;
}

interface CircleActions {
  setInvites: (invites: CircleInvite[]) => void;
  upsertInvites: (invites: CircleInvite[]) => void;
  setSelection: (people: CirclePerson[]) => void;
  setIdsToSend: (ids: string[]) => void;
  setShowStartedBanner: (show: boolean) => void;
  setPendingInvite: (invite: PendingInvite | null) => void;
  reset: () => void;
}

const initialState: CircleState = {
  invites: [],
  isLoaded: false,
  selection: [],
  idsToSend: [],
  showStartedBanner: false,
  pendingInvite: null,
};

export const useCircleStore = create<CircleState & CircleActions>((set) => ({
  ...initialState,
  setInvites: (invites) => set({ invites, isLoaded: true }),
  upsertInvites: (incoming) =>
    set((state) => {
      const byId = new Map(state.invites.map((i) => [i.id, i]));
      for (const inv of incoming) byId.set(inv.id, inv);
      return {
        invites: [...byId.values()]
          .filter((i) => i.status !== 'removed')
          .sort((a, b) => a.created_at.localeCompare(b.created_at)),
      };
    }),
  setSelection: (selection) => set({ selection }),
  setIdsToSend: (idsToSend) => set({ idsToSend }),
  setShowStartedBanner: (showStartedBanner) => set({ showStartedBanner }),
  setPendingInvite: (pendingInvite) => set({ pendingInvite }),
  // Keeps pendingInvite: it belongs to the signed-out flow.
  reset: () => set((s) => ({ ...initialState, pendingInvite: s.pendingInvite })),
}));
