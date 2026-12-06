import type { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../auth/auth.js";

export interface AuthenticatedRequest extends Request {
  authSession?: Awaited<ReturnType<typeof auth.api.getSession>>;
}

export async function requireAuth(request: AuthenticatedRequest, response: Response, next: NextFunction) {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });

  if (!session) {
    response.status(401).json({ success: false, message: "Authentication required" });
    return;
  }

  request.authSession = session;
  next();
}
