/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [react()],
  publicDir: "public",
  build: {
    lib: {
      entry: resolve(import.meta.dirname, "src/index.ts"),
      name: "OutboxList",
      formats: ["es"],
      fileName: "outbox-list",
    },
    rollupOptions: {
      external: ["react", "react/jsx-runtime"],
    },
    emptyOutDir: true,
    copyPublicDir: false,
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
