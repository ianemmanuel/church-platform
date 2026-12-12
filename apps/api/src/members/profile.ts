import type { DatabaseClient } from "@repo/db";
import type { MemberMeResponse } from "@repo/types";
import type { Member } from "./principal.js";

export function createProfileService(db: DatabaseClient) {
  return {
    async get(member: Member): Promise<MemberMeResponse> {
      const user = await db.user.findUniqueOrThrow({
        where: { id: member.userId },
        select: { displayName: true, firstName: true },
      });
      return { displayName: user.displayName, firstName: user.firstName };
    },
  };
}
