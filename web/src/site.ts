// Things that change outside the code. Paste the YouTube link here when the demo video is ready:
// e.g. "https://youtu.be/abc123XYZ" or "https://www.youtube.com/watch?v=abc123XYZ". Empty shows "coming soon".
export const VIDEO_URL = "https://youtu.be/SiRYYdyg9f0";

export const REPO_URL = "https://github.com/srujanhiremath/FogMitra";

/** The live website (stack output FogMitra.Url). The Android app fetches its settings and updates from here. */
export const SITE_URL = "https://au47cadzq4.execute-api.ap-south-1.amazonaws.com";

/** The YouTube video ID from any common link form, or null. */
export function youTubeId(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  return m ? m[1]! : null;
}
