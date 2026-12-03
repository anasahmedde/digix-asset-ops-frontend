/** Where DIGIX Suite is, for the address this app was opened at.
 *
 *  Suite keeps its sign-in only when it is on the same domain as the page it is
 *  shown in, so ams.digixpk.com must use suite.digixpk.com. The older address
 *  (and a local copy) uses the one set at build time. */
const FOR_ADDRESS: Record<string, string> = {
  "ams.digixpk.com": "https://suite.digixpk.com",
};

export function suiteUrl(): string | undefined {
  const here = typeof window === "undefined" ? "" : window.location.hostname;
  return FOR_ADDRESS[here] ?? process.env.NEXT_PUBLIC_SUITE_URL;
}
