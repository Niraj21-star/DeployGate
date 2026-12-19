import type { Request, Response, NextFunction, RequestHandler } from "express";
import type { ZodTypeAny } from "zod";

type RequestPart = "body" | "query" | "params";

export function validate(
  schema: ZodTypeAny,
  part: RequestPart = "body"
): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[part]);
    if (!result.success) {
      next(result.error);
      return;
    }
    if (part === "body") {
      req.body = result.data;
    } else if (part === "query") {
      req.query = result.data;
    } else {
      req.params = result.data;
    }
    next();
  };
}
