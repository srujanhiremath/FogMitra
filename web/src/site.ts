// Things that change outside the code. Paste the YouTube link here when the demo video is ready:
// e.g. "https://youtu.be/abc123XYZ" or "https://www.youtube.com/watch?v=abc123XYZ". Empty shows "coming soon".
export const VIDEO_URL = "";

export const REPO_URL = "https://github.com/srujanhiremath/FogMitra";

/** The YouTube video ID from any common link form, or null. */
export function youTubeId(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  return m ? m[1]! : null;
}
