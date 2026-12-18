import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/modules/persistence-replay/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/diplomacy_chess",
  },
  strict: true,
  verbose: true,
});
