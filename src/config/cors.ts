import type { CorsOptions } from "cors";
import { env } from "./env.js";

export const corsOptions: CorsOptions = {
  credentials: true,
  origin(origin, callback) {
    const allowedOrigins = env.CLIENT_URL.split(",").map((value) => value.trim()).filter(Boolean);
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error("Origin is not allowed by CORS"));
  },
};
