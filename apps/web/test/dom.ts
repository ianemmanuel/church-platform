/**
 * A small browser for component tests: jsdom, React's `act`, and the parts of
 * Clerk and Next that only exist inside a running app. The API client is the
 * real one; `fetch` is what each test answers.
 */
import { JSDOM } from "jsdom";
import { mock } from "node:test";
import * as React from "react";
import { createElement, type ReactNode } from "react";

const dom = new JSDOM("<!doctype html><body></body>", {
  url: "https://web.test/",
});
const { window } = dom;
for (const name of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "Node",
  "Event",
  "FormData",
] as const) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: name === "window" ? window : window[name],
  });
}
// Workspace UI sources lie outside this app's tsconfig, so tsx compiles their
// JSX the classic way and they expect a global `React`.
Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
process.env["NEXT_PUBLIC_API_URL"] = "https://api.test";

const getToken = () => Promise.resolve("token");
/** Who is signed in; a test may change it and render again. */
export const account = { userId: "user_1" };
mock.module("@clerk/nextjs", {
  namedExports: {
    useAuth: () => ({
      isLoaded: true,
      isSignedIn: true,
      userId: account.userId,
      getToken,
    }),
    SignInButton: ({ children }: { children: ReactNode }) => children,
  },
});
mock.module("next/link", {
  defaultExport: ({
    children,
    href,
    onClick,
    className,
  }: {
    children: ReactNode;
    href: string;
    onClick?: () => void;
    className?: string;
  }) =>
    createElement(
      "a",
      {
        href,
        className,
        onClick: (event: { preventDefault: () => void }) => {
          event.preventDefault();
          onClick?.();
        },
      },
      children,
    ),
});
mock.module("next/navigation", {
  namedExports: { useRouter: () => ({ replace: () => {} }) },
});

export interface Call {
  method: string;
  /** Path and query, without the API origin. */
  path: string;
  body: Record<string, unknown> | undefined;
}

export const calls: Call[] = [];

/** Answers every request; return `{ status, body }` to fail one. */
export function serve(
  handler: (call: Call) => unknown,
  failed: (value: unknown) => { status: number; body: unknown } | null = (v) =>
    typeof v === "object" && v !== null && "failStatus" in v
      ? { status: Number(v.failStatus), body: v }
      : null,
) {
  calls.length = 0;
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    const call: Call = {
      method: init?.method ?? "GET",
      path: url.replace("https://api.test", ""),
      body:
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : undefined,
    };
    calls.push(call);
    const reply = handler(call);
    const failure = failed(reply);
    return Promise.resolve(
      new Response(JSON.stringify(failure ? failure.body : (reply ?? {})), {
        status: failure?.status ?? 200,
      }),
    );
  }) as typeof fetch;
}

export const apiFailure = (status: number, code: string) => ({
  failStatus: status,
  error: { code, message: code },
});

export async function render(element: ReactNode) {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const settle = () =>
    act(() => new Promise<void>((done) => setTimeout(done, 20)));
  await act(() => {
    root.render(element);
    return Promise.resolve();
  });
  await settle();

  const text = () => container.textContent ?? "";
  const all = <T extends Element>(selector: string) =>
    [...container.querySelectorAll(selector)] as unknown as T[];

  /** The field inside the label that starts with these words. */
  function field(label: string) {
    const found = all<HTMLLabelElement>("label").find((l) =>
      (l.textContent ?? "").startsWith(label),
    );
    const input = found?.querySelector("input, textarea, select");
    if (!input) throw new Error(`No field "${label}"`);
    return input as HTMLInputElement;
  }

  async function type(label: string, value: string) {
    const input = field(label);
    const property = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input) as object,
      "value",
    );
    await act(() => {
      property?.set?.call(input, value);
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      return Promise.resolve();
    });
  }

  async function click(name: string) {
    const target = all<HTMLElement>("button, a").find(
      (b) => (b.textContent ?? "").trim() === name,
    );
    if (!target) throw new Error(`No control "${name}" in: ${text()}`);
    await act(() => {
      target.click();
      return Promise.resolve();
    });
    await settle();
  }

  async function submit(label: string) {
    const form = field(label).closest("form");
    if (!form) throw new Error(`"${label}" is not in a form`);
    await act(() => {
      form.dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true }),
      );
      return Promise.resolve();
    });
    await settle();
  }

  /** Whether the browser would ask before leaving the page. */
  function warnsOnLeave() {
    const event = new window.Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  async function unmount() {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    container.remove();
  }

  async function rerender(next: ReactNode) {
    await act(() => {
      root.render(next);
      return Promise.resolve();
    });
  }

  return {
    rerender,
    settle,
    text,
    all,
    field,
    type,
    click,
    submit,
    warnsOnLeave,
    unmount,
  };
}
