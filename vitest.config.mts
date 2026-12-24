import path from "node:path";
import { config } from "dotenv";
import { defineConfig } from "vitest/config";

config({ path: ".env.local", quiet: true });

// Tests get their own database next to the development one, never the real one.
const url = new URL(process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "");
if (!process.env.TEST_DATABASE_URL) url.pathname = `${url.pathname}_test`;

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    globalSetup: "./tests/global-setup.ts",
    env: { DATABASE_URL: url.toString() },
    provide: { databaseUrl: url.toString() },
  },
});

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}
