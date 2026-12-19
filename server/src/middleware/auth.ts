import type { Request, Response, NextFunction, RequestHandler } from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { AppError } from "../errors.js";
import { User, type UserRole } from "../models/User.js";

export const AUTH_COOKIE_NAME = "deploygate_token";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

interface JwtPayloadShape {
  sub: string;
  role: UserRole;
}

function isValidJwtPayload(value: unknown): value is JwtPayloadShape {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.sub === "string" &&
    mongoose.Types.ObjectId.isValid(obj.sub) &&
    (obj.role === "developer" || obj.role === "reviewer")
  );
}

async function resolveUserFromCookie(
  req: Request,
  jwtSecret: string
): Promise<AuthenticatedUser | null> {
  const token = req.cookies?.[AUTH_COOKIE_NAME];
  if (typeof token !== "string" || token.trim().length === 0) {
    return null;
  }

  let decoded: unknown;
  try {
    decoded = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
  } catch {
    return null;
  }

  if (!isValidJwtPayload(decoded)) {
    return null;
  }

  const user = await User.findById(decoded.sub).lean();
  if (!user) {
    return null;
  }

  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function createRequireAuth(jwtSecret: string): RequestHandler {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const user = await resolveUserFromCookie(req, jwtSecret);
      if (!user) {
        next(
          new AppError(401, "UNAUTHORIZED", "Authentication is required")
        );
        return;
      }
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function createOptionalAuth(jwtSecret: string): RequestHandler {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const user = await resolveUserFromCookie(req, jwtSecret);
      if (user) {
        req.user = user;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, "UNAUTHORIZED", "Authentication is required"));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          "FORBIDDEN",
          `This action requires role: ${allowedRoles.join(" or ")}`
        )
      );
      return;
    }
    next();
  };
}
