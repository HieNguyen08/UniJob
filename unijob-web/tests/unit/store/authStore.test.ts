import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase/auth', () => ({ signInWithPopup: vi.fn(), signOut: vi.fn(), onAuthStateChanged: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ _path: `${col}/${id}` })),
  getDoc: vi.fn(),
  writeBatch: vi.fn(),
  serverTimestamp: vi.fn(),
  deleteField: vi.fn(),
}));
vi.mock('@/lib/firebase', () => ({ auth: {}, googleProvider: {}, db: {} }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));

import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { getDoc, writeBatch } from 'firebase/firestore';
import toast from 'react-hot-toast';
import { NOT_MEMBER_ERROR } from '@/services/auth.service';
import { useAuthStore } from '@/store/authStore';

const member = { uid: 'u1', email: 'u1@hcmut.edu.vn', emailVerified: true, isAnonymous: false };
const outsider = { ...member, email: 'u1@gmail.com' };

/** Registers the store's listener and returns a function that emits an auth state and waits for the handler. */
function start(): (user: unknown) => Promise<void> {
  useAuthStore.getState().initialize();
  const listener = vi.mocked(onAuthStateChanged).mock.calls[0][1] as unknown as (user: unknown) => Promise<void>;
  return (user) => listener(user);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(signOut).mockResolvedValue(undefined);
  vi.mocked(getDoc).mockResolvedValue({ exists: () => true, id: 'u1', data: () => ({ displayName: 'U' }) } as never);
  useAuthStore.setState({ firebaseUser: null, userProfile: null, isAuthenticated: false, isLoading: true });
});

describe('restored session', () => {
  it('signs a verified HCMUT account in with its profile', async () => {
    await start()(member);
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, isLoading: false, userProfile: { displayName: 'U' } });
    expect(signOut).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ['a non-HCMUT', outsider],
    ['an unverified', { ...member, emailVerified: false }],
    ['an anonymous', { ...member, isAnonymous: true }],
  ])('signs %s account out without touching Firestore and says why', async (_label, user) => {
    useAuthStore.setState({ firebaseUser: member as never, isAuthenticated: true });
    await start()(user);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(getDoc).not.toHaveBeenCalled();
    expect(useAuthStore.getState()).toMatchObject({ firebaseUser: null, userProfile: null, isAuthenticated: false, isLoading: false });
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(NOT_MEMBER_ERROR);
  });
});

describe('login', () => {
  it('rejects a non-HCMUT account and leaves the message to the login page', async () => {
    const emit = start();
    // Firebase notifies the listener before signInWithPopup resolves
    vi.mocked(signInWithPopup).mockImplementation(async () => {
      await emit(outsider);
      return { user: outsider } as never;
    });
    await expect(useAuthStore.getState().login()).rejects.toThrow(NOT_MEMBER_ERROR);
    expect(signOut).toHaveBeenCalled();
    expect(getDoc).not.toHaveBeenCalled();
    expect(writeBatch).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(useAuthStore.getState()).toMatchObject({ firebaseUser: null, isAuthenticated: false, isLoading: false });
  });

  it('a later restored outsider session is still announced after a failed login', async () => {
    const emit = start();
    vi.mocked(signInWithPopup).mockRejectedValue(new Error('popup closed'));
    await expect(useAuthStore.getState().login()).rejects.toThrow('popup closed');
    await emit(outsider);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(NOT_MEMBER_ERROR);
  });
});

describe('refreshProfile', () => {
  it.each([
    ['after logout', null, null],
    ["in another user's session", { ...member, uid: 'u2' }, { uid: 'u2', displayName: 'Other' }],
  ])('a refresh that ends late does not restore the old profile %s', async (_label, firebaseUser, userProfile) => {
    useAuthStore.setState({ firebaseUser: member as never });
    let answer!: (snap: unknown) => void;
    vi.mocked(getDoc).mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }) as never);
    const refresh = useAuthStore.getState().refreshProfile();
    useAuthStore.setState({ firebaseUser: firebaseUser as never, userProfile: userProfile as never });
    answer({ exists: () => true, id: 'u1', data: () => ({ displayName: 'Old' }) });
    await refresh;
    expect(useAuthStore.getState().userProfile).toEqual(userProfile);
  });
  it('updates the profile of the same user', async () => {
    useAuthStore.setState({ firebaseUser: member as never });
    await useAuthStore.getState().refreshProfile();
    expect(useAuthStore.getState().userProfile).toMatchObject({ uid: 'u1', displayName: 'U' });
  });
});
