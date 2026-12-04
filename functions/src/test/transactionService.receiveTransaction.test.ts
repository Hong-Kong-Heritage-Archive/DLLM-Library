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

describe("TransactionService.receiveTransaction", () => {
  let service: TransactionServiceType;
  let itemService: {
    itemById: jest.Mock;
    updateItemHolder: jest.Mock;
  };
  let userService: {
    userById: jest.Mock;
  };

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
  const stranger = {
    id: "stranger-1",
    nickname: "Stranger",
    email: "stranger@example.com",
  } as User;
  const item = {
    id: "item-1",
    name: "Test item",
    ownerId: owner.id,
    holderId: holder.id,
  } as Item;

  const baseTx = {
    requestorId: holder.id,
    receiverId: owner.id,
    itemId: item.id,
    participants: [holder.id, owner.id],
    created: Timestamp.now(),
    updated: Timestamp.now(),
    locationType: TransactionLocation.FaceToFace,
    status: TransactionStatus.Transfered,
  };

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
        if (id === stranger.id) return stranger;
        return null;
      }),
    };
    service = new TransactionService(
      itemService as unknown as ItemService,
      userService as unknown as UserService,
    );

    jest.spyOn(service as any, "_transactionById").mockResolvedValue({
      ...baseTx,
    });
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

  it("allows the designated FaceToFace receiver (e.g. owner) to receive", async () => {
    await expect(
      service.receiveTransaction(owner, "tx-1", []),
    ).resolves.toMatchObject({ status: TransactionStatus.Completed });

    expect((service as any).updateItemHolderAndReload).toHaveBeenCalled();
    expect((service as any)._updateTransaction).toHaveBeenCalled();
  });

  it("records the actual receiver on FaceToFace receive", async () => {
    await expect(
      service.receiveTransaction(stranger, "tx-1", []),
    ).resolves.toMatchObject({ status: TransactionStatus.Completed });

    expect((service as any).updateItemHolderAndReload).toHaveBeenCalledWith(item, stranger);
    expect((service as any)._updateTransaction).toHaveBeenCalledWith(
      "tx-1",
      TransactionStatus.Completed,
      owner,
      expect.anything(),
      expect.objectContaining({ receiverId: stranger.id }),
      expect.anything(),
    );
  });

  it("records the receiver when FaceToFace receiverId was not designated", async () => {
    (service as any)._transactionById.mockResolvedValue({
      ...baseTx,
      receiverId: null,
    });

    await expect(
      service.receiveTransaction(owner, "tx-1", []),
    ).resolves.toMatchObject({ status: TransactionStatus.Completed });

    expect((service as any)._updateTransaction).toHaveBeenCalledWith(
      "tx-1",
      TransactionStatus.Completed,
      owner,
      expect.anything(),
      expect.objectContaining({ receiverId: owner.id }),
      expect.anything(),
    );
  });

  it("rejects a non-designated receiver for other locations", async () => {
    (service as any)._transactionById.mockResolvedValue({
      ...baseTx,
      locationType: TransactionLocation.HolderLocation,
    });

    await expect(
      service.receiveTransaction(stranger, "tx-1", []),
    ).rejects.toThrow("is not the receiver of transaction");

    expect((service as any).updateItemHolderAndReload).not.toHaveBeenCalled();
    expect((service as any)._updateTransaction).not.toHaveBeenCalled();
  });
});
