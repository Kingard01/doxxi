/**
 * Parse an API response. When the platform answers with a plain-text error page instead
 * of our JSON (a function timeout or crash on Vercel), return a readable error, not a
 * "Unexpected token" parse error.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- same contract as Response.json()
export async function readJson<T = any>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    const timedOut = res.status === 504 || /timeout|timed out/i.test(text);
    return {
      error: timedOut
        ? "This took too long and the server gave up. Try a shorter period, or try again: prices are cached, so a second try is faster."
        : `The server hit an error (${res.status}). Please try again in a moment.`,
    } as T;
  }
}
