/**
 * Saved state of one job for one user, shown through `show`. A toggle always beats the initial read, whichever ends
 * first, and nothing is shown after `close` (logout, other job).
 */
export function bookmarkSession(show: (saved: boolean) => void) {
  let open = true;
  let toggling = false;
  let toggled = false;
  let initial: boolean | undefined;
  const showInitial = () => {
    if (open && !toggling && !toggled && initial !== undefined) show(initial);
  };
  return {
    async load(read: Promise<boolean>): Promise<void> {
      initial = await read;
      showInitial();
    },
    async toggle(write: Promise<boolean>): Promise<boolean> {
      toggling = true;
      try {
        const saved = await write;
        toggled = true;
        if (open) show(saved);
        return saved;
      } finally {
        toggling = false;
        showInitial(); // only after a failed first toggle: the initial read still counts
      }
    },
    close(): void {
      open = false;
      show(false);
    },
  };
}
