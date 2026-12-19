import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors.js";

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: `Route not found: ${req.method} ${req.originalUrl.split("?")[0]}`,
      requestId: req.requestId,
    },
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.fields ? { fields: err.fields } : {}),
        requestId: req.requestId,
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    const fields = err.issues.map((issue) => ({
      field:
        issue.path.length > 0
          ? issue.path.join(".")
          : issue.code === "unrecognized_keys"
            ? issue.keys.join(", ")
            : "_root",
      message: issue.message,
    }));
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        fields,
        requestId: req.requestId,
      },
    });
    return;
  }

  // Malformed JSON body from express.json()
  if (
    err instanceof SyntaxError &&
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({
      error: {
        code: "INVALID_JSON",
        message: "Malformed JSON request body",
        requestId: req.requestId,
      },
    });
    return;
  }

  // Mongo duplicate key error fallback
  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: number }).code === 11000
  ) {
    res.status(409).json({
      error: {
        code: "CONFLICT",
        message: "A record with that unique value already exists",
        requestId: req.requestId,
      },
    });
    return;
  }

  const message = err instanceof Error ? err.message : "Unknown error";
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      requestId: req.requestId,
      message,
    })
  );

  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "Internal server error",
      requestId: req.requestId,
    },
  });
}
