import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { invitationView } from "./invitation-ticket";

const TICKET = "ticket_value_never_logged";

describe("invitation acceptance view", () => {
  it("new invitee with a ticket signs up through Clerk (ticket flow)", () => {
    assert.equal(
      invitationView({
        searchParams: { __clerk_ticket: TICKET, __clerk_status: "sign_up" },
        signedIn: false,
      }),
      "sign-up",
    );
    // Status absent: still a ticket sign-up.
    assert.equal(
      invitationView({
        searchParams: { __clerk_ticket: TICKET },
        signedIn: false,
      }),
      "sign-up",
    );
  });

  it("existing account with a ticket signs in through Clerk", () => {
    assert.equal(
      invitationView({
        searchParams: { __clerk_ticket: TICKET, __clerk_status: "sign_in" },
        signedIn: false,
      }),
      "sign-in",
    );
  });

  it("consumed tickets are reported, not re-used", () => {
    assert.equal(
      invitationView({
        searchParams: { __clerk_status: "complete" },
        signedIn: false,
      }),
      "already-accepted",
    );
  });

  it("never lets a signed-in session absorb someone else's invitation", () => {
    assert.equal(
      invitationView({
        searchParams: { __clerk_ticket: TICKET, __clerk_status: "sign_up" },
        signedIn: true,
      }),
      "already-signed-in",
    );
  });

  it("without a ticket there is no sign-up form at all (invite-only)", () => {
    for (const searchParams of [
      {},
      { __clerk_ticket: "" },
      { __clerk_status: "sign_up" },
    ]) {
      assert.equal(
        invitationView({ searchParams, signedIn: false }),
        "no-invitation",
      );
    }
  });

  it("takes the first value of repeated parameters", () => {
    assert.equal(
      invitationView({
        searchParams: {
          __clerk_ticket: [TICKET, "other"],
          __clerk_status: ["sign_in"],
        },
        signedIn: false,
      }),
      "sign-in",
    );
  });
});
