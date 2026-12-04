/// <reference types="jest" />
import type { ItemService } from "../itemService";
import type { TransactionService as TransactionServiceType } from "../transactionService";
import type { UserService } from "../userService";
import type { Item, User } from "../generated/graphql";
import {
  TransactionLocation,
  TransactionStatus,
} from "../generated/graphql";
import { Timestamp } from "firebase-admin/firestore";

jest.mock("../platform", () => ({
  db: { collection: jest.fn() },
  GetPublicUrlForGSFile: jest.fn(),
  UploadBufferToGCS: jest.fn(),
  UploadJsonToGCS: jest.fn(),
  googleMapsApiKey: "",
  sendNotificationViaEmail: jest.fn(),
}));

const { TransactionService } = require("../transactionService") as typeof import("../transactionService");

describe("TransactionService.receiveTransaction FaceToFace auth", () => {
  let service: TransactionServiceType;
  let itemService: {
    itemById: jest.Mock;
    updateItemHolder: jest.Mock;
  };
  let userService: {
    userById: jest.Mock;
  };
  let txData: Record<string, unknown>;

  const owner = {
    id: "owner-1",
    nickname: "Owner",
    email: "owner@example.com",
  } as User;
  const holder = {
    id: "holder-1",
    nickname: "Holder",
    email: "holder@example.com",
  } as User;
  const item = {
    id: "item-1",
    name: "Test item",
    ownerId: owner.id,
    holderId: holder.id,
  } as Item;

  beforeEach(() => {
    jest.clearAllMocks();
    itemService = {
      itemById: jest.fn().mockResolvedValue(item),
      updateItemHolder: jest.fn().mockResolvedValue(true),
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

    txData = {
      requestorId: holder.id,
      receiverId: null,
      itemId: item.id,
      participants: [holder.id, owner.id],
      created: Timestamp.now(),
      updated: Timestamp.now(),
      locationType: TransactionLocation.FaceToFace,
      status: TransactionStatus.Transfered,
    };

    jest.spyOn(service as any, "_transactionById").mockImplementation(async () => txData);
    jest.spyOn(service as any, "processTransactionImages").mockResolvedValue({
      gsImageUrls: null,
      publicImageUrls: null,
    });
    jest
      .spyOn(service as any, "updateItemHolderAndReload")
      .mockResolvedValue({ ...item, holderId: owner.id });
    jest.spyOn(service as any, "_updateTransaction").mockResolvedValue({
      id: "tx-1",
      status: TransactionStatus.Completed,
      item,
      requestor: holder,
      receiver: owner,
    });
  });

  it("allows FaceToFace receive when receiverId was never designated and sets caller as receiver", async () => {
    await expect(
      service.receiveTransaction(owner, "tx-1", []),
    ).resolves.toMatchObject({ status: TransactionStatus.Completed });

    expect(txData.receiverId).toBe(owner.id);
    expect((service as any).updateItemHolderAndReload).toHaveBeenCalled();
    expect((service as any)._updateTransaction).toHaveBeenCalled();
  });

  it("allows FaceToFace receive and overwrites receiverId with the caller", async () => {
    txData.receiverId = holder.id;

    await expect(
      service.receiveTransaction(owner, "tx-1", []),
    ).resolves.toMatchObject({ status: TransactionStatus.Completed });

    expect(txData.receiverId).toBe(owner.id);
  });
});
