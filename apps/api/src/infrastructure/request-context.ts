/**
 * The current request's correlation id, available to code that has no access
 * to the request (audit records). Outside a request there is none.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export const requestContext = new AsyncLocalStorage<{ requestId: string }>();

export const currentRequestId = (): string | null =>
  requestContext.getStore()?.requestId ?? null;
