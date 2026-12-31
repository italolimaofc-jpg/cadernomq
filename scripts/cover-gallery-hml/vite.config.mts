import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export default defineConfig({
  root,
  plugins: [react(), tailwindcss()],
  server: { host: "127.0.0.1", port: 41731, strictPort: true },
  resolve: {
    alias: [
      {
        find: "@/integrations/supabase/client",
        replacement: path.join(root, "scripts/cover-gallery-hml/mock-client.ts"),
      },
      { find: "@", replacement: path.join(root, "src") },
    ],
  },
});
