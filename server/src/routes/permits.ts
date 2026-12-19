import { Router } from "express";
import type { AppConfig } from "../config.js";
import { createPermitController } from "../controllers/permitController.js";
import { createOptionalAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { verifyPermitSchema } from "../schemas/permit.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export function createPermitsRouter(config: AppConfig): Router {
  const router = Router();
  const controller = createPermitController(config);
  const optionalAuth = createOptionalAuth(config.jwtSecret);

  router.post(
    "/verify",
    optionalAuth,
    validate(verifyPermitSchema),
    asyncHandler(controller.verify)
  );

  return router;
}
