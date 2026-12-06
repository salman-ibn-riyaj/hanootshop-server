import type { NextFunction, Response } from "express";
import type { AuthenticatedRequest } from "./requireAuth.js";
import { roles, type AppRole } from "../auth/permissions.js";

export function requireRole(...allowedRoles: AppRole[]) {
  return (request: AuthenticatedRequest, response: Response, next: NextFunction) => {
    const role = request.authSession?.user.role as AppRole | undefined;
    if (!role || !allowedRoles.includes(role)) {
      response.status(403).json({ success: false, message: "Insufficient permissions" });
      return;
    }
    next();
  };
}

export function requirePermission(resource: string, action: string) {
  return (request: AuthenticatedRequest, response: Response, next: NextFunction) => {
    const role = request.authSession?.user.role as AppRole | undefined;
    const roleDefinition = role ? roles[role] : undefined;
    if (!roleDefinition) {
      response.status(403).json({ success: false, message: "Insufficient permissions" });
      return;
    }

    const result = roleDefinition.authorize({ [resource]: [action] });
    if (!result.success) {
      response.status(403).json({ success: false, message: "Insufficient permissions" });
      return;
    }
    next();
  };
}
