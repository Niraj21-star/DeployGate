import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { CookieOptions, Request, Response } from "express";
import type { AppConfig } from "../config.js";
import { AppError } from "../errors.js";
import { AUTH_COOKIE_NAME } from "../middleware/auth.js";
import { User } from "../models/User.js";
import type { LoginInput, RegisterInput } from "../schemas/auth.js";

const BCRYPT_ROUNDS = 10;

function getCookieOptions(config: AppConfig): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: config.cookieSecure,
    path: "/",
    maxAge: config.jwtMaxAgeMs,
  };
}

function signAuthToken(
  userId: string,
  role: "developer" | "reviewer",
  config: AppConfig
): string {
  return jwt.sign(
    { sub: userId, role },
    config.jwtSecret,
    {
      algorithm: "HS256",
      expiresIn: config.jwtExpiresIn as jwt.SignOptions["expiresIn"],
    }
  );
}

function formatUser(user: {
  _id: { toString(): string };
  name: string;
  email: string;
  role: "developer" | "reviewer";
  createdAt: Date;
}) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function createAuthController(config: AppConfig) {
  return {
    async register(req: Request, res: Response): Promise<void> {
      const input = req.body as RegisterInput;
      const existing = await User.findOne({ email: input.email }).lean();
      if (existing) {
        throw new AppError(
          409,
          "EMAIL_ALREADY_EXISTS",
          "An account with this email already exists"
        );
      }

      const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
      // Public registration always creates developer accounts only.
      const user = await User.create({
        name: input.name,
        email: input.email,
        passwordHash,
        role: "developer",
      });

      const token = signAuthToken(user._id.toString(), user.role, config);
      res.cookie(AUTH_COOKIE_NAME, token, getCookieOptions(config));
      res.status(201).json({ user: formatUser(user) });
    },

    async login(req: Request, res: Response): Promise<void> {
      const input = req.body as LoginInput;
      const user = await User.findOne({ email: input.email }).select(
        "+passwordHash"
      );
      if (!user) {
        throw new AppError(
          401,
          "INVALID_CREDENTIALS",
          "Invalid email or password"
        );
      }

      const matches = await bcrypt.compare(input.password, user.passwordHash);
      if (!matches) {
        throw new AppError(
          401,
          "INVALID_CREDENTIALS",
          "Invalid email or password"
        );
      }

      const token = signAuthToken(user._id.toString(), user.role, config);
      res.cookie(AUTH_COOKIE_NAME, token, getCookieOptions(config));
      res.status(200).json({ user: formatUser(user) });
    },

    async logout(_req: Request, res: Response): Promise<void> {
      res.clearCookie(AUTH_COOKIE_NAME, {
        httpOnly: true,
        sameSite: "lax",
        secure: config.cookieSecure,
        path: "/",
      });
      res.status(200).json({ ok: true });
    },

    async me(req: Request, res: Response): Promise<void> {
      if (!req.user) {
        throw new AppError(401, "UNAUTHORIZED", "Authentication is required");
      }
      res.status(200).json({ user: req.user });
    },
  };
}
