import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { env } from "../config/env.js";

export function createDatabase() {
  if (!env.DATABASE_URL) {
    return null;
  }

  const sql = neon(env.DATABASE_URL);
  return drizzle(sql);
}

export const db = createDatabase();
