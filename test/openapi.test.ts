import { describe, it } from "node:test";
import assert from "node:assert/strict";
import "./setup-env-process.js";
import express from "express";
import type { Server } from "node:http";
import { buildOpenApiDocument, toJsonSchema } from "../src/docs/openapi.js";
import { createDocsRouter, isDocsEnabled } from "../src/docs/router.js";
import { docsCsp, securityHeaders } from "../src/middleware/security.js";
import {
  createBookingSchema,
  rescheduleBookingSchema,
} from "../src/routes/bookings.js";
import {
  sessionSlotsQuerySchema,
  slotsQuerySchema,
} from "../src/routes/availability.js";

const STAGING_BASE = "https://staging.k8s.astrolumina.ro/api/booking";

const EXPECTED_PATHS = [
  "/",
  "/health",
  "/api/availability/slots",
  "/api/availability/slots/session/{sessionKey}",
  "/api/event-types",
  "/api/event-types/{id}",
  "/api/sessions",
  "/api/bookings",
  "/api/bookings/{uid}",
  "/api/bookings/{uid}/reschedule",
  "/send-email",
  "/send-email-with-attachments",
  "/send-contact-email",
  "/events/seats/{eventId}",
  "/events/attendees",
  "/events/send-event-confirmation",
];

async function listen(app: express.Express): Promise<{ server: Server; base: string }> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

describe("openapi document", () => {
  it("has OpenAPI 3.1 and all expected paths", () => {
    const document = buildOpenApiDocument();
    assert.equal(document["openapi"], "3.1.0");
    assert.deepEqual(
      Object.keys(document["paths"] as Record<string, unknown>).sort(),
      EXPECTED_PATHS.sort(),
    );
  });

  it("documents local and staging servers", () => {
    const servers = buildOpenApiDocument()["servers"] as Array<{ url: string }>;
    assert.ok(servers.some((s) => s.url.startsWith("http://localhost:")));
    assert.ok(servers.some((s) => s.url === STAGING_BASE));
  });

  it("keeps create-booking required fields", () => {
    const schema = toJsonSchema(createBookingSchema);
    const required = (schema["required"] as string[]) ?? [];
    assert.ok(required.includes("start"));
    assert.ok(required.includes("attendee"));
    assert.ok(!required.includes("sessionKey"));
    assert.ok(!required.includes("eventTypeId"));
    assert.equal(schema["$schema"], undefined);
  });

  it("keeps reschedule and slots required fields", () => {
    assert.deepEqual(toJsonSchema(rescheduleBookingSchema)["required"], ["start"]);
    assert.deepEqual(toJsonSchema(slotsQuerySchema)["required"], [
      "eventTypeId",
      "startTime",
      "endTime",
    ]);
    assert.deepEqual(toJsonSchema(sessionSlotsQuerySchema)["required"], [
      "startTime",
      "endTime",
    ]);
  });
});

describe("docs router", () => {
  it("is disabled in production", () => {
    assert.equal(isDocsEnabled("production"), false);
    assert.equal(isDocsEnabled("staging"), true);
    assert.equal(isDocsEnabled("development"), true);
  });

  it("returns 404 for every docs path in production", async () => {
    const app = express();
    app.use(createDocsRouter("production"));
    const { server, base } = await listen(app);
    try {
      for (const path of ["/docs", "/docs/", "/openapi.json", "/docs/openapi.json"]) {
        const response = await fetch(base + path);
        assert.equal(response.status, 404, path);
      }
    } finally {
      server.close();
    }
  });

  it("serves the spec and UI outside production", async () => {
    const app = express();
    app.use(createDocsRouter("staging"));
    const { server, base } = await listen(app);
    try {
      for (const path of ["/openapi.json", "/docs/openapi.json"]) {
        const response = await fetch(base + path);
        assert.equal(response.status, 200, path);
        assert.equal((await response.json())["openapi"], "3.1.0", path);
      }
      const ui = await fetch(base + "/docs");
      assert.equal(ui.status, 200);
      assert.match(ui.headers.get("content-type") ?? "", /text\/html/);
      assert.match(await ui.text(), /swagger-ui/i);
    } finally {
      server.close();
    }
  });

  it("relaxes CSP only for /docs", async () => {
    const app = express();
    app.use(securityHeaders);
    app.use(docsCsp);
    app.get("/docs", (_req, res) => res.type("html").send("<html>docs</html>"));
    app.get("/health", (_req, res) => res.json({ status: "ok" }));
    const { server, base } = await listen(app);
    try {
      const docs = await fetch(base + "/docs");
      assert.match(docs.headers.get("content-security-policy") ?? "", /'unsafe-inline'/);
      const health = await fetch(base + "/health");
      assert.match(health.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    } finally {
      server.close();
    }
  });
});
