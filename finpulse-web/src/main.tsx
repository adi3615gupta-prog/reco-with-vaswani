import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// API routing is now handled by the centralized src/lib/api.ts module.
// No more global fetch monkey-patching — all API calls go through api.ts helpers.

// After a new deploy, an open tab still asks for the old file names, which no longer exist.
// Reload once to pick up the new version instead of showing a module error.
window.addEventListener("vite:preloadError", (event) => {
  const last = Number(sessionStorage.getItem("np_chunk_reload_at") || 0);
  if (Date.now() - last < 30000) return; // already reloaded just now: let the error show
  sessionStorage.setItem("np_chunk_reload_at", String(Date.now()));
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(<App />);
