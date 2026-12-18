import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Self-hosted fonts (SIL Open Font License): no calls to Google Fonts.
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/noto-sans-devanagari/index.css";
import { App } from "./App";
import "./styles.css";
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
