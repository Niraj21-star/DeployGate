import { Router } from "express";
import type { AppConfig } from "../config.js";
import { createAuditController } from "../controllers/auditController.js";
import { createRequireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { listAuditQuerySchema } from "../schemas/audit.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export function createAuditRouter(config: AppConfig): Router {
  const router = Router();
  const controller = createAuditController();
  const requireAuth = createRequireAuth(config.jwtSecret);

  router.use(requireAuth);

  router.get(
    "/",
    validate(listAuditQuerySchema, "query"),
    asyncHandler(controller.list)
  );
  router.get("/verify", asyncHandler(controller.verify));

  return router;
}
