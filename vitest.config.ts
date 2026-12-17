import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        main: "./src/worker/index.ts",
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            ENVIRONMENT: "test",
            APP_URL: "https://app.test",
            TEST_MIGRATIONS: migrations,
            ADMIN_SETUP_TOKEN: "test-setup-token-123",
            UDDOKTAPAY_API_KEY: "test-uddokta-key",
            AD_NETWORK_CALLBACK_SECRET: "test-network-secret",
            TURNSTILE_SECRET_KEY: "", // tests never call Cloudflare; ignore any local .dev.vars value
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts"], include: ["test/**/*.test.ts"] },
  };
});
