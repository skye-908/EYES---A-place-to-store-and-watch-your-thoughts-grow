// Which Google client the app signs in with: the one built into EYES, or one the
// user made in their own Google Cloud project. Each project has a sync folder of
// its own in a Drive, so data synced with one client is not seen with another's.

export interface GoogleClient {
  clientId: string;
  clientSecret: string;
}

/** The user's own client, unless it is the built-in one filled in by hand (then the built-in's secret counts: it may be newer). */
export function ownClient(stored: GoogleClient | null, builtIn: GoogleClient | null): GoogleClient | null {
  return stored?.clientId && stored.clientId !== builtIn?.clientId ? stored : null;
}

export function clientToUse(stored: GoogleClient | null, builtIn: GoogleClient | null): GoogleClient | null {
  return ownClient(stored, builtIn) ?? builtIn;
}
