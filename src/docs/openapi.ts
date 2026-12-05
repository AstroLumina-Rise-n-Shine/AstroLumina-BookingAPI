import { z } from "zod";
import { env } from "../config/env.js";
import { SESSION_SLUGS } from "../config/session-slugs.js";
import {
  sessionSlotsQuerySchema,
  slotsQuerySchema,
} from "../routes/availability.js";
import {
  createBookingSchema,
  rescheduleBookingSchema,
} from "../routes/bookings.js";
import {
  contactSchema,
  emailSchema,
  emailWithAttachmentsSchema,
} from "../routes/email.js";
import { attendeeSchema, confirmationSchema } from "../routes/events.js";

type JsonSchema = Record<string, unknown>;
type JsonObject = Record<string, unknown>;

/**
 * Convert a Zod request schema to a JSON Schema suitable for OpenAPI 3.1.
 * `io: "input"` keeps refinements, coercions and transforms on the request
 * side; the `$schema` marker is removed because OpenAPI documents carry the
 * dialect at the document root.
 */
export function toJsonSchema(schema: z.ZodType): JsonSchema {
  const json = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
  }) as JsonSchema;
  delete json["$schema"];
  return json;
}

const errorResponse = {
  description: "Error",
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: { error: { type: "string" } },
        required: ["error"],
      },
    },
  },
};

const jsonOk = (description: string) => ({
  description,
  content: {
    "application/json": {
      schema: { type: "object", additionalProperties: true },
    },
  },
});

const textOk = (description: string) => ({
  description,
  content: {
    "text/plain": { schema: { type: "string" } },
  },
});

const jsonBody = (schema: z.ZodType) => ({
  required: true,
  content: { "application/json": { schema: toJsonSchema(schema) } },
});

function queryParameters(schema: z.ZodObject): Array<Record<string, unknown>> {
  const json = toJsonSchema(schema);
  const properties = (json["properties"] ?? {}) as Record<
    string,
    Record<string, unknown>
  >;
  const required = new Set((json["required"] as string[] | undefined) ?? []);
  return Object.entries(properties).map(([name, propertySchema]) => ({
    name,
    in: "query",
    required: required.has(name),
    schema: propertySchema,
  }));
}

const healthResponse = {
  description: "Service health",
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: {
          status: { type: "string" },
          uptime: { type: "number" },
          timestamp: { type: "string", format: "date-time" },
          node: { type: "string" },
          memory: {
            type: "object",
            properties: {
              rss: { type: "string" },
              heapUsed: { type: "string" },
            },
            required: ["rss", "heapUsed"],
          },
          environment: { type: "string" },
        },
        required: [
          "status",
          "uptime",
          "timestamp",
          "node",
          "memory",
          "environment",
        ],
      },
    },
  },
};

const eventSeatsResponse = {
  description: "Seat availability",
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: {
          eventId: { type: "string" },
          availableSeats: { type: "integer" },
          maxSeats: { type: "integer" },
          bookedSeats: { type: "integer" },
        },
        required: ["eventId", "availableSeats", "maxSeats", "bookedSeats"],
      },
    },
  },
};

const attendeeResponse = {
  description: "Attendee registered",
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: {
          success: { type: "boolean" },
          attendeeId: { type: "string" },
        },
        required: ["success", "attendeeId"],
      },
    },
  },
};

const sessionKeyParameter = {
  name: "sessionKey",
  in: "path",
  required: true,
  description: "AstroLumina session key",
  schema: { type: "string", enum: Object.keys(SESSION_SLUGS) },
};

const eventTypeIdParameter = {
  name: "id",
  in: "path",
  required: true,
  description: "Cal.com event type ID",
  schema: { type: "integer" },
};

const uidParameter = {
  name: "uid",
  in: "path",
  required: true,
  description: "Booking UID",
  schema: { type: "string" },
};

const eventIdParameter = {
  name: "eventId",
  in: "path",
  required: true,
  description: "Event ID",
  schema: { type: "string" },
};

const bookingListParameters = [
  { name: "status", in: "query", required: false, schema: { type: "string" } },
  {
    name: "attendeeEmail",
    in: "query",
    required: false,
    schema: { type: "string", format: "email" },
  },
  {
    name: "afterStart",
    in: "query",
    required: false,
    schema: { type: "string", format: "date-time" },
  },
  {
    name: "beforeEnd",
    in: "query",
    required: false,
    schema: { type: "string", format: "date-time" },
  },
  { name: "take", in: "query", required: false, schema: { type: "integer" } },
  { name: "skip", in: "query", required: false, schema: { type: "integer" } },
  {
    name: "eventTypeId",
    in: "query",
    required: false,
    schema: { type: "integer" },
  },
];

export function buildOpenApiDocument(): JsonObject {
  return {
    openapi: "3.1.0",
    info: {
      title: "AstroLumina Booking API",
      version: "1.0.0",
      description:
        "Cal.com availability, bookings and event email for AstroLumina. Docs are available only outside production.",
    },
    servers: [
      {
        url: `http://localhost:${env.BOOKING_API_SERVER_PORT}`,
        description: "Local",
      },
      {
        url: "https://staging.k8s.astrolumina.ro/api/booking",
        description: "Staging",
      },
    ],
    tags: [
      { name: "Availability", description: "Cal.com availability" },
      { name: "Event Types", description: "Cal.com event types and sessions" },
      { name: "Bookings", description: "Booking management" },
      { name: "Email", description: "Transactional email" },
      { name: "Events", description: "Event seats and attendees" },
      { name: "Health", description: "Service health" },
    ],
    paths: {
      "/api/availability/slots": {
        get: {
          tags: ["Availability"],
          summary: "Available slots",
          description:
            "Returns available Cal.com slots for an event type and date range.",
          parameters: queryParameters(slotsQuerySchema),
          responses: {
            "200": jsonOk("Available slots"),
            "400": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/api/availability/slots/session/{sessionKey}": {
        get: {
          tags: ["Availability"],
          summary: "Available slots for a session",
          description:
            "Resolves the Cal.com event type from the session key and returns its slots.",
          parameters: [
            sessionKeyParameter,
            ...queryParameters(sessionSlotsQuerySchema),
          ],
          responses: {
            "200": jsonOk("Available slots for the session"),
            "400": errorResponse,
            "404": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/api/event-types": {
        get: {
          tags: ["Event Types"],
          summary: "List event types",
          responses: {
            "200": jsonOk("Cal.com event types"),
            "500": errorResponse,
          },
        },
      },
      "/api/event-types/{id}": {
        get: {
          tags: ["Event Types"],
          summary: "Get event type",
          parameters: [eventTypeIdParameter],
          responses: {
            "200": jsonOk("Cal.com event type"),
            "400": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/api/sessions": {
        get: {
          tags: ["Event Types"],
          summary: "List AstroLumina sessions",
          description:
            "Returns the three AstroLumina session types with their Cal.com status.",
          responses: {
            "200": jsonOk("AstroLumina session catalog"),
            "500": errorResponse,
          },
        },
      },
      "/api/bookings": {
        get: {
          tags: ["Bookings"],
          summary: "List bookings",
          parameters: bookingListParameters,
          responses: {
            "200": jsonOk("Bookings"),
            "500": errorResponse,
          },
        },
        post: {
          tags: ["Bookings"],
          summary: "Create booking",
          requestBody: jsonBody(createBookingSchema),
          responses: {
            "200": jsonOk("Created booking"),
            "400": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/api/bookings/{uid}": {
        get: {
          tags: ["Bookings"],
          summary: "Get booking",
          parameters: [uidParameter],
          responses: {
            "200": jsonOk("Booking"),
            "404": errorResponse,
            "500": errorResponse,
          },
        },
        delete: {
          tags: ["Bookings"],
          summary: "Cancel booking",
          parameters: [uidParameter],
          responses: {
            "200": jsonOk("Cancelled booking"),
            "404": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/api/bookings/{uid}/reschedule": {
        patch: {
          tags: ["Bookings"],
          summary: "Reschedule booking",
          parameters: [uidParameter],
          requestBody: jsonBody(rescheduleBookingSchema),
          responses: {
            "200": jsonOk("Rescheduled booking"),
            "400": errorResponse,
            "404": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/send-email": {
        post: {
          tags: ["Email"],
          summary: "Send a template email",
          requestBody: jsonBody(emailSchema),
          responses: {
            "200": jsonOk("Email sent"),
            "400": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/send-email-with-attachments": {
        post: {
          tags: ["Email"],
          summary: "Send an email with attachments",
          requestBody: jsonBody(emailWithAttachmentsSchema),
          responses: {
            "200": jsonOk("Email with attachments sent"),
            "400": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/send-contact-email": {
        post: {
          tags: ["Email"],
          summary: "Send the contact form email",
          requestBody: jsonBody(contactSchema),
          responses: {
            "200": jsonOk("Contact email sent"),
            "400": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/events/seats/{eventId}": {
        get: {
          tags: ["Events"],
          summary: "Seat availability",
          parameters: [eventIdParameter],
          responses: {
            "200": eventSeatsResponse,
            "500": errorResponse,
          },
        },
      },
      "/events/attendees": {
        post: {
          tags: ["Events"],
          summary: "Register an attendee",
          requestBody: jsonBody(attendeeSchema),
          responses: {
            "200": attendeeResponse,
            "400": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/events/send-event-confirmation": {
        post: {
          tags: ["Events"],
          summary: "Register attendees and send event confirmation",
          requestBody: jsonBody(confirmationSchema),
          responses: {
            "200": jsonOk("Event confirmation processed"),
            "400": errorResponse,
            "500": errorResponse,
          },
        },
      },
      "/health": {
        get: {
          tags: ["Health"],
          summary: "Service health",
          responses: { "200": healthResponse },
        },
      },
      "/": {
        get: {
          tags: ["Health"],
          summary: "Liveness probe",
          responses: { "200": textOk("API is up and running") },
        },
      },
    },
  };
}
