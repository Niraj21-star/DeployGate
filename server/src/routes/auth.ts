import { Router } from "express";
import type { AppConfig } from "../config.js";
import { createAuthController } from "../controllers/authController.js";
import { createRequireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { loginSchema, registerSchema } from "../schemas/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export function createAuthRouter(config: AppConfig): Router {
  const router = Router();
  const controller = createAuthController(config);
  const requireAuth = createRequireAuth(config.jwtSecret);

  router.post("/register", validate(registerSchema), asyncHandler(controller.register));
  router.post("/login", validate(loginSchema), asyncHandler(controller.login));
  router.post("/logout", asyncHandler(controller.logout));
  router.get("/me", requireAuth, asyncHandler(controller.me));

  return router;
}
