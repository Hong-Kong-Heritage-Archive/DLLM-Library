/// <reference types="jest" />
import { ItemService } from "../itemService";

import {
  Item,
  Location,
  LocationInput,
  ItemCondition,
  ItemStatus,
  Language,
  User,
  Role,
} from "../generated/graphql";

import {
  CONTENT_RATING_CENSOR_THRESHOLD,
  DEFAULT_CONTENT_RATING,
} from "../contentRatingDefaults";

describe("ItemService.tokenizeName", () => {
  let service: ItemService;
  const mockCategoryService = {} as any;
  const mockSystemService = {} as any;

  beforeEach(() => {
    service = new ItemService(mockCategoryService, mockSystemService);
  });

  it("returns empty array for empty or whitespace-only input", () => {
    expect((service as any).tokenizeName("")).toEqual([]);
    expect((service as any).tokenizeName("   ")).toEqual([]);
  });

  it("splits simple ASCII words and lowercases them", () => {
    expect((service as any).tokenizeName("Hello World")).toEqual([
      "hello",
      "world",
    ]);
  });

  it("collapses multiple spaces between words", () => {
    expect((service as any).tokenizeName(" multiple   spaces ")).toEqual([
      "multiple",
      "spaces",
    ]);
  });

  it("groups ASCII letters/digits together and separates punctuation/symbols", () => {
    expect((service as any).tokenizeName("123abc!@#")).toEqual(["123abc"]);
  });

  it("treats latin characters as individual tokens", () => {
    expect((service as any).tokenizeName("Café-au-lait")).toEqual([
      "café",
      "au",
      "lait",
    ]);
  });

  it("handles mixed scripts, grouping trailing ASCII letters", () => {
    expect((service as any).tokenizeName("中文测试abc")).toEqual([
      "中",
      "文",
      "测",
      "试",
      "abc",
    ]);
  });

  it("Words into tokens with any punctuation or symbols", () => {
    expect((service as any).tokenizeName("well-being")).toEqual([
      "well",
      "being",
    ]);
  });

  it("Skip articles and short common words", () => {
    expect(
      (service as any).tokenizeName("The Lion, the Witch and the Wardrobe"),
    ).toEqual(["lion", "witch", "wardrobe"]);
  });

  it("Removes duplicate tokens", () => {
    expect((service as any).tokenizeName("test test TEST TeSt")).toEqual([
      "test",
    ]);
  });
});

describe("ItemService.shouldCensorItem", () => {
  let service: ItemService;
  const mockCategoryService = {} as any;
  const mockSystemService = {} as any;

  // Test Defaults - visible by default.
  // Owner, holder, user all different.
  let item = null as any;
  let user = null as any;

  function censorItems() {
    item.contentRating = 3;
    user.visibleContentRating = 2;
  }

  // Reset values
  beforeEach(() => {
    service = new ItemService(mockCategoryService, mockSystemService);

    item = {
      ownerId: "1",
      holderId: "2",
      contentRating: 2,
    } as any;
    user = {
      id: "3",
      visibleContentRating: 3,
    } as any;
  });

  it("Show users items below or at visible content rating", () => {
    item.contentRating = 2;
    user.visibleContentRating = 2;

    expect((service as any).shouldCensorItem(item, user)).toEqual(false);
  });

  it("Hide from users items above visible content rating", () => {
    censorItems();

    expect((service as any).shouldCensorItem(item, user)).toEqual(true);
  });

  it("Apply default content rating threshold for unauthenticated users", () => {
    // Guests fall back to DEFAULT_CONTENT_RATING (Category IIB / 2B = 3).
    expect(DEFAULT_CONTENT_RATING).toBe(3);

    item.contentRating = 2;
    item.contentRatingChecked = true;
    expect((service as any).shouldCensorItem(item, null)).toEqual(false);

    item.contentRating = DEFAULT_CONTENT_RATING;
    item.contentRatingChecked = true;
    expect((service as any).shouldCensorItem(item, null)).toEqual(false);

    item.contentRating = CONTENT_RATING_CENSOR_THRESHOLD - 1;
    expect((service as any).shouldCensorItem(item, null)).toEqual(false);

    item.contentRating = CONTENT_RATING_CENSOR_THRESHOLD;
    expect((service as any).shouldCensorItem(item, null)).toEqual(true);
  });

  it("falls back to DEFAULT_CONTENT_RATING (2B/3) when logged-in user object has no visibleContentRating property at all", () => {
    // Distinct from null/undefined-on-key: the field was never present on the user.
    expect(DEFAULT_CONTENT_RATING).toBe(3);
    const userWithoutRatingField = { id: "3" } as any;
    expect(
      Object.prototype.hasOwnProperty.call(
        userWithoutRatingField,
        "visibleContentRating",
      ),
    ).toBe(false);

    // Would be censored if fallback were Category I (1).
    item.contentRating = 2;
    item.contentRatingChecked = true;
    expect(
      (service as any).shouldCensorItem(item, userWithoutRatingField),
    ).toEqual(false);

    item.contentRating = DEFAULT_CONTENT_RATING;
    item.contentRatingChecked = true;
    expect(
      (service as any).shouldCensorItem(item, userWithoutRatingField),
    ).toEqual(false);

    // Above 2B threshold — hide (checked so censor-threshold gate is not the cause).
    item.contentRating = DEFAULT_CONTENT_RATING + 1;
    item.contentRatingChecked = true;
    expect(
      (service as any).shouldCensorItem(item, userWithoutRatingField),
    ).toEqual(true);
  });

  it("falls back to DEFAULT_CONTENT_RATING (2B/3) when logged-in user has null visibleContentRating", () => {
    user.visibleContentRating = null;

    item.contentRating = 2;
    item.contentRatingChecked = true;
    expect((service as any).shouldCensorItem(item, user)).toEqual(false);

    item.contentRating = DEFAULT_CONTENT_RATING;
    item.contentRatingChecked = true;
    expect((service as any).shouldCensorItem(item, user)).toEqual(false);

    item.contentRating = DEFAULT_CONTENT_RATING + 1;
    item.contentRatingChecked = true;
    expect((service as any).shouldCensorItem(item, user)).toEqual(true);
  });

  it("Show users their own items regardless of content rating", () => {
    censorItems();
    item.ownerId = "1";
    user.id = "1";

    expect((service as any).shouldCensorItem(item, user)).toEqual(false);
  });

  it("Show holders items regardless of content rating", () => {
    censorItems();
    item.ownerId = "2";
    item.holderId = "1";
    user.id = "1";

    expect((service as any).shouldCensorItem(item, user)).toEqual(false);
  });

  it("Show admin all items regardless of content rating", () => {
    censorItems();
    item.ownerId = "1";
    user.id = "2";
    user.role = Role.Admin;

    expect((service as any).shouldCensorItem(item, user)).toEqual(false);
  });

  it("Show all items when bypass is true", () => {
    censorItems();
    item.ownerId = "1";
    item.holderId = "2";
    user.id = "3";

    expect((service as any).shouldCensorItem(item, user, true)).toEqual(false);
  });

  it("Shadow ban test - basic test", () => {
    // Shadow ban items that are not censored
    item.shadowBanned = true;
    expect((service as any).shouldCensorItem(item, user)).toEqual(true);
  });

  it("Shadow ban test - item visible to owner", () => {
    item.ownerId = "1";
    user.id = "1";

    item.shadowBanned = true;
    expect((service as any).shouldCensorItem(item, user)).toEqual(false);
  });

  it("Shadow ban test - item visible to holder", () => {
    item.holderId = "2";
    user.id = "2";

    item.shadowBanned = true;
    expect((service as any).shouldCensorItem(item, user)).toEqual(false);
  });

  it("Shadow ban test - item visible to admin", () => {
    user.role = Role.Admin;

    item.shadowBanned = true;
    expect((service as any).shouldCensorItem(item, user)).toEqual(false);
  });
});

describe("ItemService.recentAddedItems visibility and pagination", () => {
  let service: ItemService;
  const mockCategoryService = {} as any;
  const mockSystemService = {} as any;

  const viewer = {
    id: "viewer",
    visibleContentRating: 2,
  } as User;

  // Docs ordered newest-first (as created desc). Ratings 1 visible, 3 censored.
  const candidateDocs = [
    { id: "a", contentRating: 1, status: "AVAILABLE" },
    { id: "b", contentRating: 3, status: "AVAILABLE" },
    { id: "c", contentRating: 1, status: "AVAILABLE" },
    { id: "d", contentRating: 3, status: "AVAILABLE" },
    { id: "e", contentRating: 1, status: "AVAILABLE" },
  ];

  beforeEach(() => {
    service = new ItemService(mockCategoryService, mockSystemService);
    jest
      .spyOn(service as any, "_fetchRecentAddedCandidateDocs")
      .mockResolvedValue(candidateDocs);
    jest
      .spyOn(service as any, "_itemQueryToItem")
      .mockImplementation(async (doc: any, loggedInUser: any) => {
        if ((service as any).shouldCensorItem(doc, loggedInUser)) {
          return null;
        }
        return {
          id: doc.id,
          contentRating: doc.contentRating,
          status: doc.status,
        };
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("applies content rating before pagination so page size stays full", async () => {
    const page = await service.recentAddedItems(viewer, 2, 0, [], false);

    expect(page).toHaveLength(2);
    expect(page.map((item) => item.id)).toEqual(["a", "c"]);
  });

  it("returns the next page of visible items after censored ones are skipped", async () => {
    const page = await service.recentAddedItems(viewer, 2, 2, [], false);

    expect(page).toHaveLength(1);
    expect(page.map((item) => item.id)).toEqual(["e"]);
  });

  it("counts only items visible under the same content rating filter", async () => {
    const count = await service.totalRecentAddedItemsCount(viewer, [], null);

    expect(count).toBe(3);
  });

  it("keeps list length and count aligned for the same viewer", async () => {
    const allVisible = await service.recentAddedItems(
      viewer,
      100,
      0,
      [],
      false,
    );
    const count = await service.totalRecentAddedItemsCount(viewer, [], null);

    expect(count).toBe(allVisible.length);
  });

  it("applies status filter before pagination for stable page size", async () => {
    (service as any)._fetchRecentAddedCandidateDocs.mockResolvedValue([
      { id: "a", contentRating: 1, status: "AVAILABLE" },
      { id: "b", contentRating: 1, status: "RESERVED" },
      { id: "c", contentRating: 1, status: "AVAILABLE" },
      { id: "d", contentRating: 1, status: "RESERVED" },
      { id: "e", contentRating: 1, status: "AVAILABLE" },
    ]);

    const page = await service.recentAddedItems(
      viewer,
      2,
      0,
      [],
      false,
      "AVAILABLE",
    );
    const count = await service.totalRecentAddedItemsCount(
      viewer,
      [],
      "AVAILABLE",
    );

    expect(page).toHaveLength(2);
    expect(page.map((item) => item.id)).toEqual(["a", "c"]);
    expect(count).toBe(3);
  });
});
