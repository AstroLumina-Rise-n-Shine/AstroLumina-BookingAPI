// instrument.ts — must be imported before all other modules
import { env } from "./config/env.js";

import * as Sentry from "@sentry/node";
import { nodeProfilingIntegration } from "@sentry/profiling-node";

if (env.BOOKING_API_SENTRY_DSN) {
  const isProduction = env.NODE_ENV === "production";

  Sentry.init({
    dsn: env.BOOKING_API_SENTRY_DSN,
    environment: env.NODE_ENV,
    release: env.SENTRY_RELEASE || undefined,

    sampleRate: 1.0,
    includeLocalVariables: true,
    maxBreadcrumbs: 100,

    tracesSampler: (samplingContext) => {
      // v11: the span name lives directly on the sampling context.
      const name = samplingContext.name ?? "";
      // Sample 100% of booking endpoints
      if (name.includes("/api/")) {
        return 1.0;
      }
      if (name.includes("/health")) {
        return 0.01;
      }
      return isProduction ? 0.2 : 1.0;
    },

    tracePropagationTargets: [
      "localhost",
      /^https:\/\/api\.cal\.com/,
      /^https:\/\/astrolumina\.pages\.dev/,
      /^https:\/\/develop\.astrolumina\.pages\.dev/,
      /^https:\/\/.*\.astrolumina\.com/,
      /^https:\/\/.*\.astrolumina\.ro/,
    ],

    integrations: [
      // Versions are aligned (@sentry/node 11.x + @sentry/profiling-node 11.x),
      // so the profiling integration typechecks without a suppression.
      nodeProfilingIntegration(),
      Sentry.captureConsoleIntegration({ levels: ["error", "warn"] }),
      Sentry.anrIntegration({ captureStackTrace: true }),
    ],
    profileSessionSampleRate: isProduction ? 0.1 : 1.0,
    profileLifecycle: "trace",
    beforeSend: (event) => {
      if (event.exception?.values) {
        for (const exception of event.exception.values) {
          if (exception.value) {
            exception.value = exception.value
              .replace(/cal_live_[a-zA-Z0-9_]+/g, "cal_live_[REDACTED]")
              .replace(
                /CALCOM_API_KEY['":\s]*['"]?[\w-]+['"]?/gi,
                "CALCOM_API_KEY=[REDACTED]",
              );
          }
        }
      }
      return event;
    },

    beforeSendSpan: (span) => {
      // v11 spans carry attributes (no `data` bag on StreamedSpanJSON).
      span.attributes = {
        ...span.attributes,
        "service.name": "astrolumina-booking-api",
      };
      return span;
    },

    initialScope: {
      tags: {
        service: "astrolumina-booking-api",
        runtime: "node.js",
        framework: "express",
      },
    },
  });
}

export { Sentry };
