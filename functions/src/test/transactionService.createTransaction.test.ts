/// <reference types="jest" />
import type { ItemService } from "../itemService";
import type { TransactionService as TransactionServiceType } from "../transactionService";
import type { UserService } from "../userService";
import type { Item, User } from "../generated/graphql";
import {
  TransactionLocation,
  TransactionStatus,
} from "../generated/graphql";

jest.mock("../platform", () => ({
  db: { collection: jest.fn() },
  GetPublicUrlForGSFile: jest.fn(),
  UploadBufferToGCS: jest.fn(),
  UploadJsonToGCS: jest.fn(),
  googleMapsApiKey: "",
  sendNotificationViaEmail: jest.fn(),
}));

const { db, sendNotificationViaEmail } = require("../platform") as typeof import("../platform");
const { TransactionService } = require("../transactionService") as typeof import("../transactionService");

const mockCollection = db.collection as jest.Mock;
const mockAdd = jest.fn();
const mockTransactionsCollection = { add: mockAdd };

describe("TransactionService.createTransaction owner-as-holder guard", () => {
  let service: TransactionServiceType;
  let itemService: {
    itemById: jest.Mock;
  };
  let userService: {
    userById: jest.Mock;
  };

  const owner = {
    id: "owner-1",
    nickname: "Owner",
    email: "owner@example.com",
    location: { latitude: 22.3, longitude: 114.2 },
  } as User;
  const holder = {
    id: "holder-1",
    nickname: "Holder",
    email: "holder@example.com",
    location: { latitude: 22.4, longitude: 114.1 },
  } as User;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAdd.mockResolvedValue({ id: "tx-1" });
    mockCollection.mockImplementation((name: string) => {
      if (name === "transactions") return mockTransactionsCollection;
      throw new Error(`Unexpected collection: ${name}`);
    });
    (sendNotificationViaEmail as jest.Mock).mockResolvedValue(undefined);

    itemService = {
      itemById: jest.fn(),
    };
    userService = {
      userById: jest.fn().mockImplementation(async (id: string) => {
        if (id === owner.id) return owner;
        if (id === holder.id) return holder;
        return null;
      }),
    };
    service = new TransactionService(
      itemService as unknown as ItemService,
      userService as unknown as UserService,
    );
  });

  it("rejects when the owner requests their own book with null holderId", async () => {
    const item = {
      id: "item-1",
      name: "Owned book",
      ownerId: owner.id,
      holderId: null,
    } as Item;
    itemService.itemById.mockResolvedValue(item);

    await expect(
      service.createTransaction(
        owner,
        item.id,
        TransactionLocation.HolderLocation,
        0,
        "I want my own book",
      ),
    ).rejects.toThrow("cannot request item");

    expect(mockAdd).not.toHaveBeenCalled();
  });

  it("rejects when the owner requests their own book with empty holderId", async () => {
    const item = {
      id: "item-1",
      name: "Owned book",
      ownerId: owner.id,
      holderId: "",
    } as Item;
    itemService.itemById.mockResolvedValue(item);

    await expect(
      service.createTransaction(
        owner,
        item.id,
        TransactionLocation.HolderLocation,
        0,
        "I want my own book",
      ),
    ).rejects.toThrow("cannot request item");

    expect(mockAdd).not.toHaveBeenCalled();
  });

  it("allows the owner to request when a different user is the holder", async () => {
    const item = {
      id: "item-1",
      name: "Loaned book",
      ownerId: owner.id,
      holderId: holder.id,
    } as Item;
    itemService.itemById.mockResolvedValue(item);
    jest.spyOn(service as any, "_transactionsNotStatus").mockResolvedValue({
      size: 0,
    });

    const result = await service.createTransaction(
      owner,
      item.id,
      TransactionLocation.HolderLocation,
      0,
      "Please return / re-request",
    );

    expect(result).toMatchObject({
      id: "tx-1",
      status: TransactionStatus.Pending,
      requestor: owner,
      item,
    });
    expect(mockAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        requestorId: owner.id,
        itemId: item.id,
        status: TransactionStatus.Pending,
      }),
    );
  });
});
