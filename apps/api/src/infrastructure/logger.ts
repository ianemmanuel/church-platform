import {
  pino,
  type DestinationStream,
  type Logger,
  type LoggerOptions,
} from "pino";
import type { Env } from "../config/env.js";
import { rawErrorForLog } from "./log-serializers.js";

export type { Logger };

/**
 * Structured JSON logger. In development, output is piped through
 * pino-pretty for readability; everywhere else it stays as JSON lines.
 *
 * Credentials must never reach the logs, so auth headers and cookies are
 * redacted ahead of Phase 2 (token-bearing requests).
 */
export function createLogger(
  env: Pick<Env, "NODE_ENV" | "LOG_LEVEL">,
  /** Optional output stream (tests). Defaults to stdout. */
  destination?: DestinationStream,
): Logger {
  const options: LoggerOptions = {
    level: env.LOG_LEVEL,
    base: { service: "api" },
    serializers: { err: rawErrorForLog },
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        'req.headers["svix-signature"]',
        "headers.authorization",
        "headers.cookie",
        'res.headers["set-cookie"]',
      ],
      censor: "[redacted]",
    },
    ...(env.NODE_ENV === "development" && destination === undefined
      ? {
          transport: {
            target: "pino-pretty",
            options: { colorize: true, translateTime: "SYS:HH:MM:ss.l" },
          },
        }
      : {}),
  };
  return destination === undefined ? pino(options) : pino(options, destination);
}
