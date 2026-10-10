import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/** Demo playground build (separate from the library bundle). */
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist-demo",
  },
});
