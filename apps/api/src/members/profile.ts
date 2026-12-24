import { validateDisplayName, publicName } from "@repo/content";
import type { DatabaseClient } from "@repo/db";
import type { MemberMeResponse } from "@repo/types";
import { invalidField } from "../infrastructure/input.js";
import type { Member } from "./principal.js";
import { memberWrite } from "./write.js";

export function createProfileService(db: DatabaseClient) {
  return {
    /** Null returns to showing the first name. Never written from Clerk. */
    async setDisplayName(member: Member, input: string | null): Promise<void> {
      let displayName: string | null = null;
      if (input !== null) {
        const result = validateDisplayName(input);
        if (!result.ok) throw invalidField("displayName", result.message);
        displayName = result.value;
      }
      await memberWrite(db, member, async (tx) => {
        await tx.user.update({
          where: { id: member.userId },
          data: { displayName },
        });
        // A listing shows the display name: without one there is none.
        if (displayName === null) {
          await tx.directoryListing.deleteMany({
            where: { userId: member.userId },
          });
        }
      });
    },

    async get(member: Member): Promise<MemberMeResponse> {
      const user = await db.user.findUniqueOrThrow({
        where: { id: member.userId },
        select: { displayName: true, firstName: true },
      });
      return {
        displayName: publicName(user.displayName),
        firstName: publicName(user.firstName),
      };
    },
  };
}
