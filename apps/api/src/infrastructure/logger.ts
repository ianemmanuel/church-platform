import { pino, type Logger } from "pino";
import type { Env } from "../config/env.js";

export type { Logger };

/**
 * Structured JSON logger. In development, output is piped through
 * pino-pretty for readability; everywhere else it stays as JSON lines.
 *
 * Credentials must never reach the logs, so auth headers and cookies are
 * redacted ahead of Phase 2 (token-bearing requests).
 */
export function createLogger(env: Pick<Env, "NODE_ENV" | "LOG_LEVEL">): Logger {
  return pino({
    level: env.LOG_LEVEL,
    base: { service: "api" },
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        'res.headers["set-cookie"]',
      ],
      censor: "[redacted]",
    },
    ...(env.NODE_ENV === "development"
      ? {
          transport: {
            target: "pino-pretty",
            options: { colorize: true, translateTime: "SYS:HH:MM:ss.l" },
          },
        }
      : {}),
  });
}
