/** Reads a value from the host's per-tab session store; a missing or failing store reads as undefined. */
export async function readSession(key: string): Promise<unknown> {
  try {
    return await trek.session.get(key);
  } catch {
    return undefined;
  }
}

/** Writes to the host's session store; it is a convenience only, so failures are ignored. */
export function writeSession(key: string, value: unknown): void {
  try {
    void Promise.resolve(trek.session.set(key, value)).catch(() => {});
  } catch {
    // no session store
  }
}
