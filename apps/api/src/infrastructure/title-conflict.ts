/**
 * Two requests can pick the same slug for the same title at the same moment;
 * the unique index refuses the second. That is a conflict, not a server fault.
 */
import { Prisma } from "@repo/db";
import { AppError } from "../http/errors.js";

export function titleConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new AppError(
      409,
      "TITLE_CONFLICT",
      "Another item with this title was saved at the same moment. Try again.",
      { cause: error },
    );
  }
  throw error;
}
