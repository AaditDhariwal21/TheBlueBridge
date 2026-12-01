/**
 * "You have N new notifications" is said once per sign-in, not on every page load: signing in
 * arms it (AuthProvider), and the poller takes it with the first count it loads. A reload or a
 * remembered session coming back is not a sign-in, so it stays quiet then.
 */
let pending = false;

export function expectSignInSummary(): void {
  pending = true;
}

/** True once after each sign-in. */
export function takeSignInSummary(): boolean {
  const was = pending;
  pending = false;
  return was;
}
