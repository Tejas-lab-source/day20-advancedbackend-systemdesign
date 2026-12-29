import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // For UI work: `npx vite dashboard/web` while the containers run.
  server: { proxy: { "/api": "http://localhost:8080" } },
});
