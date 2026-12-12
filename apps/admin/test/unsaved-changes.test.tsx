import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";

const { window } = new JSDOM("<!doctype html><body></body>");
for (const name of [
  "window",
  "document",
  "navigator",
  "Event",
  "FormData",
] as const) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === "window" ? window : window[name],
  });
}
Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });

const announcement = {
  id: "a1",
  slug: "a",
  title: "Picnic",
  body: "Saturday",
  status: "DRAFT",
  publishAt: null,
  expiresAt: null,
  isLive: false,
  version: 1,
  canEdit: true,
  actions: [],
};
const plan = {
  id: "p1",
  slug: "p",
  title: "Psalms",
  description: "",
  status: "DRAFT",
  structureFrozen: false,
  version: 1,
  canEdit: true,
  actions: [],
  days: [],
};
// A save that stays in flight until the test lets it finish.
let finish: () => void = () => {};
const saved = (data: object) => () =>
  new Promise((resolve) => {
    finish = () => resolve({ ok: true, data });
  });

mock.module("next/navigation", {
  namedExports: { useRouter: () => ({ replace: () => {} }) },
});
mock.module("@/app/(protected)/announcements/actions", {
  namedExports: {
    createAnnouncementAction: saved(announcement),
    saveAnnouncementAction: saved(announcement),
    transitionAnnouncementAction: saved(announcement),
  },
});
mock.module("@/app/(protected)/plans/actions", {
  namedExports: {
    createPlanAction: saved(plan),
    savePlanAction: saved(plan),
    transitionPlanAction: saved(plan),
  },
});

describe("unsaved changes in admin editors", async () => {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { AnnouncementEditor } =
    await import("@/components/announcement-editor");
  const { PlanEditor } = await import("@/components/plan-editor");

  const warns = () => {
    const event = new window.Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  async function check(element: React.ReactNode) {
    const container = window.document.body.appendChild(
      window.document.createElement("div"),
    );
    const root = createRoot(container);
    await act(() => {
      root.render(element);
      return Promise.resolve();
    });
    assert.equal(warns(), false, "untouched");

    const input = container.querySelector("input");
    assert.ok(input);
    const property = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    );
    await act(() => {
      property?.set?.call(input, "Something else");
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      return Promise.resolve();
    });
    assert.equal(warns(), true, "edited");

    await act(() => {
      container
        .querySelector("form")
        ?.dispatchEvent(
          new window.Event("submit", { bubbles: true, cancelable: true }),
        );
      return Promise.resolve();
    });
    assert.equal(input.matches(":disabled"), true, "locked while saving");

    await act(() => {
      finish();
      return Promise.resolve();
    });
    assert.equal(input.matches(":disabled"), false);
    assert.equal(warns(), false, "saved");

    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }

  it("announcement editor", async () => {
    await check(<AnnouncementEditor initial={announcement as never} />);
  });

  it("plan editor", async () => {
    await check(<PlanEditor initial={plan as never} sermons={[]} />);
  });
});
