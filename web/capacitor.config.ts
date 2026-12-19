import type { CapacitorConfig } from "@capacitor/cli";

// The Android app bundles the web build (web/dist), so it opens with no signal.
const config: CapacitorConfig = {
  appId: "com.fogmitra.app",
  appName: "FogMitra",
  webDir: "dist",
  android: { allowMixedContent: false },
  plugins: {
    // The app is one dark Drive screen: light status-bar icons ("DARK" = for a dark background).
    // Inject --safe-area-inset-* CSS variables; the page pads itself (styles.css, "Android app").
    SystemBars: { style: "DARK", insetsHandling: "css", initialViewportFitValueHint: "cover" },
  },
};

export default config;
