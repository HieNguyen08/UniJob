import { create } from 'zustand';
import toast from 'react-hot-toast';
import type { User as FirebaseUser } from 'firebase/auth';
import type { User } from '@/types';
import {
  NOT_MEMBER_ERROR,
  getCurrentUserProfile,
  onAuthChanged,
  requireHcmutMember,
  signInWithGoogle,
  signOut,
} from '@/services/auth.service';

// While login() runs, the login page shows its error; the auth listener must not show it a second time.
let loginInFlight = false;

interface AuthState {
  firebaseUser: FirebaseUser | null;
  userProfile: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;

  // Actions
  initialize: () => () => void;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  firebaseUser: null,
  userProfile: null,
  isLoading: true,
  isAuthenticated: false,

  initialize: () => {
    const unsubscribe = onAuthChanged(async (user) => {
      const announce = !loginInFlight;
      try {
        if (user) {
          await requireHcmutMember(user);
          const profile = await getCurrentUserProfile(user.uid);
          set({
            firebaseUser: user,
            userProfile: profile,
            isAuthenticated: true,
            isLoading: false,
          });
        } else {
          set({
            firebaseUser: null,
            userProfile: null,
            isAuthenticated: false,
            isLoading: false,
          });
        }
      } catch (error) {
        if (error instanceof Error && error.message === NOT_MEMBER_ERROR) {
          if (announce) toast.error(NOT_MEMBER_ERROR);
        } else {
          console.error('Error initializing auth:', error);
        }
        set({
          firebaseUser: null,
          userProfile: null,
          isAuthenticated: false,
          isLoading: false,
        });
      }
    });
    return unsubscribe;
  },

  login: async () => {
    loginInFlight = true;
    try {
      set({ isLoading: true });
      const user = await signInWithGoogle();
      const profile = await getCurrentUserProfile(user.uid);
      set({
        firebaseUser: user,
        userProfile: profile,
        isAuthenticated: true,
        isLoading: false,
      });
    } catch (error) {
      set({ isLoading: false });
      throw error;
    } finally {
      loginInFlight = false;
    }
  },

  logout: async () => {
    await signOut();
    set({
      firebaseUser: null,
      userProfile: null,
      isAuthenticated: false,
    });
  },

  refreshProfile: async () => {
    const { firebaseUser } = get();
    if (firebaseUser) {
      const profile = await getCurrentUserProfile(firebaseUser.uid);
      // the user may have logged out, or another one logged in, while this was loading
      if (get().firebaseUser?.uid === firebaseUser.uid) set({ userProfile: profile });
    }
  },
}));
