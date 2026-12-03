// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MockedProvider, MockedResponse } from "@apollo/client/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExchangePointNames, { EXCHANGE_POINT_NAME_QUERY } from "./ExchangePointNames";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

const userMock = (
  userId: string,
  user: { id: string; nickname: string | null } | null,
): MockedResponse => ({
  request: { query: EXCHANGE_POINT_NAME_QUERY, variables: { userId } },
  result: { data: { user } },
  delay: 0,
});

describe("ExchangePointNames", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("resolves selected users in order and updates when selections change", async () => {
    const mocks = [
      userMock("first-id", { id: "first-id", nickname: "First" }),
      userMock("second-id", { id: "second-id", nickname: "Second" }),
      userMock("third-id", { id: "third-id", nickname: "Third" }),
    ];
    const render = (ids: string[]) => (
      <MockedProvider mocks={mocks}>
        <ExchangePointNames ids={ids} />
      </MockedProvider>
    );

    await act(async () => root.render(render(["second-id", "first-id"])));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(container.textContent).toBe("Second, First");

    await act(async () => root.render(render(["third-id"])));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(container.textContent).toBe("Third");
  });

  it("shows unknown for deleted users and users without nicknames", async () => {
    const mocks = [
      userMock("deleted-id", null),
      userMock("unnamed-id", { id: "unnamed-id", nickname: null }),
    ];
    await act(async () =>
      root.render(
        <MockedProvider mocks={mocks}>
          <ExchangePointNames ids={["deleted-id", "unnamed-id"]} />
        </MockedProvider>,
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(container.textContent).toBe("Unknown, Unknown");
  });

  it("reports lookup errors instead of displaying an ID", async () => {
    const mocks: MockedResponse[] = [{
      request: {
        query: EXCHANGE_POINT_NAME_QUERY,
        variables: { userId: "failed-id" },
      },
      error: new Error("Network error"),
      delay: 0,
    }];
    await act(async () =>
      root.render(
        <MockedProvider mocks={mocks}>
          <ExchangePointNames ids={["failed-id"]} />
        </MockedProvider>,
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(container.textContent).toBe("Error loading exchange points");
  });
});
