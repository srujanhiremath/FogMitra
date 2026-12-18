/** Scroll to a section of the landing page, from any page (routes use the hash, so sections can't). */
export function goSection(id: string) {
  const go = () => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  if (location.hash && location.hash !== "#/") { location.hash = "#/"; setTimeout(go, 120); } else go();
}
