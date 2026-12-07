import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins";
import { Resend } from "resend";
import { env } from "../config/env.js";
import { db } from "../db/client.js";
import { accounts, sessions, users, verifications } from "../db/schema/index.js";
import { accessControl, roles } from "./permissions.js";

if (!db) {
  throw new Error("DATABASE_URL is required to initialize authentication");
}

const resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL ?? env.CLIENT_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: users,
      session: sessions,
      account: accounts,
      verification: verifications,
    },
  }),
  trustedOrigins: env.CLIENT_URL.split(",").map((value) => value.trim()).filter(Boolean),
  advanced: {
    useSecureCookies: env.NODE_ENV === "production",
    crossSubDomainCookies: {
      enabled: false,
    },
    defaultCookieAttributes: {
      secure: env.NODE_ENV === "production",
      httpOnly: true,
      sameSite: "lax",
    },
    database: {
      generateId: "uuid",
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      if (!resend || !env.EMAIL_FROM) return;
      await resend.emails.send({
        from: env.EMAIL_FROM,
        to: user.email,
        subject: "Reset your Hanoot Shop password",
        text: `Reset your password: ${url}`,
      });
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      if (!resend || !env.EMAIL_FROM) return;
      await resend.emails.send({
        from: env.EMAIL_FROM,
        to: user.email,
        subject: "Verify your Hanoot Shop email",
        text: `Verify your email: ${url}`,
      });
    },
  },
  socialProviders: {
    google: {
      clientId: env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
    },
  },
  plugins: [
    admin({
      ac: accessControl,
      roles,
      defaultRole: "user",
      adminRoles: ["admin", "superadmin"],
    }),
  ],
});
