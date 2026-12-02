import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// /api проксіюється на FastAPI, тож у коді фронтенду всі запити відносні
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8000" },
  },
});
