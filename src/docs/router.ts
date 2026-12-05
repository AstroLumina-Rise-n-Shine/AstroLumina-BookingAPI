import { Router, type Request, type Response } from "express";
import swaggerUi from "swagger-ui-express";
import { buildOpenApiDocument } from "./openapi.js";

export function isDocsEnabled(nodeEnv: string): boolean {
  return nodeEnv !== "production";
}

/**
 * Serves the OpenAPI document and Swagger UI outside production.
 * The UI fetches the spec from the relative `openapi.json` so it keeps
 * working behind the ingress prefix strip (`/api/booking` -> `/`).
 */
export function createDocsRouter(nodeEnv: string): Router {
  const router = Router();

  if (!isDocsEnabled(nodeEnv)) {
    router.use((_req, res) => {
      res.status(404).json({ error: "Route not found" });
    });
    return router;
  }

  const document = buildOpenApiDocument();
  const send = (_req: Request, res: Response): void => {
    res.json(document);
  };

  router.get("/openapi.json", send);
  router.get("/docs/openapi.json", send);
  router.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(null, {
      customSiteTitle: "AstroLumina Booking API",
      swaggerOptions: { url: "openapi.json" },
    }),
  );

  return router;
}
