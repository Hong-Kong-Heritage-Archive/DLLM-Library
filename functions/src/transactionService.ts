import { Timestamp } from "firebase-admin/firestore";
import {
  db,
  GetPublicUrlForGSFile,
  sendNotificationViaEmail,
} from "./platform";
import {
  IncompleteRequest,
  IncompleteRequestsPage,
  Item,
  Transaction,
  TransactionStatus,
  User,
  TransactionLocation,
} from "./generated/graphql";
import { ItemService } from "./itemService";
import { UserService } from "./userService";

const INCOMPLETE_EXCLUDED_STATUSES: TransactionStatus[] = [
  TransactionStatus.Completed,
  TransactionStatus.Cancelled,
  TransactionStatus.Expired,
];

type TransactionModel = Omit<
  Transaction,
  | "id"
  | "requestor"
  | "item"
  | "receiver"
  | "createdAt"
  | "updatedAt"
  | "expireAt"
> & {
  requestorId: string;
  receiverId?: string | null;
  itemId: string;
  participants: string[]; // Array containing requestorId, receiverId, holderId and ownerId
  created: Timestamp;
  updated: Timestamp;
  expired?: Timestamp;
  locationType?: TransactionLocation;
  gsImageUrls?: string[];
  gsThumbnailUrls?: string[];
  parentTransactionId?: string | null;
};

type EmailDetail = {
  subject: string;
  body: string;
};
export class TransactionService {
  // Placeholder for transaction service methods
  // Implement methods like createTransaction, approveTransaction, etc.
  constructor(
    private itemService: ItemService,
    private userService: UserService, // geofire.geohashForLocation is a function that takes a location and returns a geohash
  ) {}

  async transactionById(id: string): Promise<Transaction | null> {
    let data = await this._transactionById(id);
    const user = await this.userService.userById(data.requestorId);
    // check if the transaction is open
    if (
      data.status !== TransactionStatus.Completed &&
      data.status !== TransactionStatus.Cancelled &&
      data.status !== TransactionStatus.Expired
    ) {
      if (data.expired && data.expired.toDate() < new Date()) {
        if (!user) {
          throw new Error(`User with id ${data.requestorId} not found`);
        }
        await this._cancelTransaction(user, id, true);
        data.status = TransactionStatus.Expired;
      }
    }

    const rv = await this._transactionModeltoTransaction(id, data);
    return rv;
  }

  async _transactionById(id: string): Promise<TransactionModel> {
    const transactionDoc = await db.collection("transactions").doc(id).get();
    if (!transactionDoc.exists || !transactionDoc.data()) {
      throw new Error(`Transaction with id ${id} not found`);
    }
    const data = transactionDoc.data() as TransactionModel;
    return data;
  }

  async transactionsNotStatus(
    itemId: string | null,
    userId: string | null,
    statuses: TransactionStatus[],
  ): Promise<Transaction[]> {
    const transactionsMap = await this._transactionsNotStatus(
      itemId,
      userId,
      statuses,
    );
    const transactions: Transaction[] = [];
    for (const [id, data] of transactionsMap) {
      const transaction = await this._transactionModeltoTransaction(id, data);
      transactions.push(transaction);
    }
    return transactions;
  }

  async _transactionsNotStatus(
    itemId: string | null,
    userId: string | null,
    statuses: TransactionStatus[],
  ): Promise<Map<string, TransactionModel>> {
    let query = db.collection("transactions").orderBy("updated", "desc");

    if (itemId) {
      query = query.where("itemId", "==", itemId);
    }
    if (userId) {
      query = query.where("participants", "array-contains", userId);
    }
    if (statuses.length > 0) {
      query = query.where("status", "not-in", statuses);
    }

    const transactionDocs = await query.get();
    const transactions: Map<string, TransactionModel> = new Map();

    for (const doc of transactionDocs.docs) {
      const data = doc.data() as TransactionModel;
      transactions.set(doc.id, data);
    }

    return transactions;
  }

  async _transactionModeltoTransaction(
    id: string,
    data: TransactionModel,
  ): Promise<Transaction> {
    const item = await this.itemService.itemById(null, data.itemId, true);
    if (!item) {
      throw new Error(`Item with id ${data.itemId} not found`);
    }
    const requestor = await this.userService.userById(data.requestorId);
    if (!requestor) {
      throw new Error(`Requestor with id ${data.requestorId} not found`);
    }
    let receiver: User | null = null;
    if (data.receiverId) {
      receiver = await this.userService.userById(data.receiverId);
      if (!receiver) {
        throw new Error(`Receiver with id ${data.receiverId} not found`);
      }
    }
    return {
      id: id,
      item: item,
      location: data.location,
      requestor: requestor,
      receiver: receiver,
      status: data.status,
      details: data.details,
      createdAt: data.created.seconds * 1000,
      updatedAt: data.updated.seconds * 1000,
      expireAt: data.expired ? data.expired.seconds * 1000 : undefined,
      images: data.images,
    };
  }
  // contact all party for the transaction
  async contactHolder(
    requestor: User,
    itemId: string,
    locationType: TransactionLocation,
    locationIndex: number,
    subject: string,
    emailContent: string,
    details: string,
  ): Promise<boolean> {
    // Logic to create a transaction
    const item = await this.itemService.itemById(requestor, itemId);
    if (!item) {
      throw new Error(`Item with id ${itemId} not found`);
    }
    let toList = [requestor.email];
    let ccList: string[] = [];
    let holder: User | null = null;
    if (item.holderId) {
      holder = await this.userService.userById(item.holderId);
      if (holder) {
        toList.push(holder.email);
      }
    }
    const owner = await this.userService.userById(item.ownerId);
    if (owner) {
      if (holder === null) {
        holder = owner;
      }
      toList.push(owner.email);
    } else {
      throw new Error(`Owner with id ${item.ownerId} not found`);
    }
    let location = holder.location;
    let locationName = holder.address;
    // for any ExchangePoint location type, we should create chained transactions
    // for from holder to exchange point, then from exchange point to requestor
    let exchangeId: string | null = null;
    let exchangeName: string | undefined | null = undefined;
    switch (locationType) {
      case TransactionLocation.HolderLocation:
        location = holder.location;
        break;
      case TransactionLocation.RequestorLocation:
        location = requestor.location;
        locationName = requestor.address;
        break;
      case TransactionLocation.RequestorPublicExchangePoint:
        if (
          requestor.exchangePoints &&
          requestor.exchangePoints.length > locationIndex
        ) {
          exchangeId = requestor.exchangePoints[locationIndex];
          const exchangePoint = await this.userService.userById(exchangeId);
          if (exchangePoint) {
            toList.push(exchangePoint.email);
            exchangeName = exchangePoint.nickname;
            location = exchangePoint.location;
          } else {
            throw new Error(`Exchange point with id ${exchangeId} not found`);
          }
        }
        break;
      case TransactionLocation.HolderPublicExchangePoint:
        if (
          holder.exchangePoints &&
          holder.exchangePoints.length > locationIndex
        ) {
          exchangeId = holder.exchangePoints[locationIndex];
          const exchangePoint = await this.userService.userById(exchangeId);
          if (exchangePoint) {
            exchangeName = exchangePoint.nickname;
            location = exchangePoint.location;
          } else {
            throw new Error(`Exchange point with id ${exchangeId} not found`);
          }
        }
        break;
    }
    const participants = [requestor.id, owner.id];
    if (holder) {
      participants.push(holder.id);
    }
    if (emailContent === "") {
      if (exchangeId) {
        emailContent = `I'm ${requestor.nickname}. I was thinking about reading ${item.name} and know you have a copy via BookGuide. Would it be alright if I borrowed it from you for a bit?
  If you're happy to lend it, I have a slight favor to ask about getting it. Since our schedules are a bit all over the place, could you pass the book to ${exchangeName}? I can easily meet up with ${exchangeName} to grab it later on.
  Let me know if that works for you. No rush at all!`;
      } else {
        emailContent = `I'm ${requestor.nickname}. I was thinking about reading ${item.name} and know you have a copy via BookGuide. Would it be alright if I borrowed it from you for a bit?
If you're happy to lend it, I have a slight favor to ask about getting it. Can we meet ${locationName} within 2 weeks.
Let me know if that works for you. No rush at all!`;
      }
    }
    if (subject === "") {
      subject = `Interested in borrowing your ${item.name}`;
    }
    if (exchangeId) {
      participants.push(exchangeId);
    }

    // Notify the users

    sendNotificationViaEmail(
      toList,
      ccList,
      subject,
      emailContent,
      "item/" + itemId,
    );
    return true;
  }

  async createTransaction(
    requestor: User,
    itemId: string,
    locationType: TransactionLocation,
    locationIndex: number,
    details: string,
  ): Promise<Transaction> {
    // Logic to create a transaction
    const item = await this.itemService.itemById(requestor, itemId);
    if (!item) {
      throw new Error(`Item with id ${itemId} not found`);
    }
    // Owner already holds the item when holderId is unset — cannot request own book
    if (
      requestor.id === item.ownerId &&
      (item.holderId == null || item.holderId === "")
    ) {
      throw new Error(
        `Owner with id ${requestor.id} cannot request item with id ${itemId} while holding it`,
      );
    }
    let toList = [requestor.email];
    let ccList: string[] = [];
    let holder: User | null = null;
    if (item.holderId) {
      holder = await this.userService.userById(item.holderId);
      if (holder) {
        toList.push(holder.email);
      }
    }
    const owner = await this.userService.userById(item.ownerId);
    if (owner) {
      if (holder === null) {
        holder = owner;
      }
      toList.push(owner.email);
    } else {
      throw new Error(`Owner with id ${item.ownerId} not found`);
    }
    let location = holder.location;
    let maxOpenTransactions = 2;
    // for any ExchangePoint location type, we should create chained transactions
    // for from holder to exchange point, then from exchange point to requestor
    let exchangeId: string | null = null;
    switch (locationType) {
      case TransactionLocation.HolderLocation:
        location = holder.location;
        break;
      case TransactionLocation.RequestorLocation:
        location = requestor.location;
        break;
      case TransactionLocation.RequestorPublicExchangePoint:
        maxOpenTransactions++;
        if (
          requestor.exchangePoints &&
          requestor.exchangePoints.length > locationIndex
        ) {
          exchangeId = requestor.exchangePoints[locationIndex];
          const exchangePoint = await this.userService.userById(exchangeId);
          if (exchangePoint) {
            toList.push(exchangePoint.email);
            location = exchangePoint.location;
          } else {
            throw new Error(`Exchange point with id ${exchangeId} not found`);
          }
        }
        break;
      case TransactionLocation.HolderPublicExchangePoint:
        maxOpenTransactions++;
        if (
          holder.exchangePoints &&
          holder.exchangePoints.length > locationIndex
        ) {
          exchangeId = holder.exchangePoints[locationIndex];
          const exchangePoint = await this.userService.userById(exchangeId);
          if (exchangePoint) {
            location = exchangePoint.location;
          } else {
            throw new Error(`Exchange point with id ${exchangeId} not found`);
          }
        }
        break;
    }
    // check if there is 2 open transactions for the item
    const existingTransactions = await this._transactionsNotStatus(
      itemId,
      null,
      [
        TransactionStatus.Completed,
        TransactionStatus.Cancelled,
        TransactionStatus.Expired,
      ],
    );

    if (existingTransactions.size >= maxOpenTransactions) {
      throw new Error(
        `There are already ${maxOpenTransactions} open transactions for item with id ${itemId}`,
      );
    }
    const participants = [requestor.id, owner.id];
    if (holder) {
      participants.push(holder.id);
    }
    if (exchangeId) {
      participants.push(exchangeId);
    }

    const transactionModel: TransactionModel = {
      requestorId: requestor.id,
      receiverId: exchangeId,
      itemId: itemId,
      participants: [...new Set(participants)], // Remove duplicates
      created: Timestamp.now(),
      updated: Timestamp.now(),
      expired: Timestamp.fromDate(
        new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
      ), // expire in 14 days
      location: location,
      locationType: locationType,
      status: TransactionStatus.Pending,
      details: details,
    };
    // Save transaction to the database
    const transactionRef = await db
      .collection("transactions")
      .add(transactionModel);
    if (!transactionRef.id) {
      throw new Error("Failed to create transaction");
    }

    // for chained transaction, create another transaction from exchange point to requestor
    if (exchangeId) {
      const chainedTransactionModel: TransactionModel = {
        requestorId: requestor.id,
        itemId: itemId,
        created: transactionModel.created,
        updated: transactionModel.updated,
        expired: transactionModel.expired,
        receiverId: requestor.id,
        location: location,
        status: TransactionStatus.Pending,
        participants: [requestor.id, exchangeId, owner.id], // Add participants array
        parentTransactionId: transactionRef.id,
        details: details,
      };
      const chainedTransactionRef = await db
        .collection("transactions")
        .add(chainedTransactionModel);
      if (!chainedTransactionRef.id) {
        throw new Error("Failed to create chained transaction");
      }
    }
    // Notify participants (best-effort — do not fail the persisted request)
    try {
      await sendNotificationViaEmail(
        toList,
        ccList,
        "New Transaction Request",
        `You have a new transaction request for item ${item.name} from ${requestor.nickname}.`,
        "transaction/" + transactionRef.id,
      );
    } catch (emailError) {
      console.error(
        "createTransaction: failed to send notification email:",
        emailError,
      );
    }
    let rv: Transaction = {
      id: transactionRef.id,
      item: item,
      requestor: requestor,
      status: transactionModel.status,
      createdAt: transactionModel.created.seconds * 1000,
      updatedAt: transactionModel.updated.seconds * 1000,
      expireAt: transactionModel.expired
        ? transactionModel.expired.seconds * 1000
        : undefined,
    };
    return rv;
  }

  async createQuickTransaction(
    holder: User,
    itemId: string,
    details: string,
  ): Promise<Transaction> {
    // Logic to create a quick transaction
    const item = await this.itemService.itemById(holder, itemId);
    if (!item) {
      throw new Error(`Item with id ${itemId} not found`);
    }
    if (!this.itemService.isHolder(item, holder)) {
      throw new Error(
        `User with id ${holder.id} is not the holder or owner of item with id ${itemId}`,
      );
    }

    const transactionModel: TransactionModel = {
      requestorId: holder.id,
      itemId: itemId,
      created: Timestamp.now(),
      updated: Timestamp.now(),
      locationType: TransactionLocation.FaceToFace,
      expired: Timestamp.fromDate(new Date(Date.now() + 60 * 60 * 1000)), // expire in 1 hour,
      status: TransactionStatus.Transfered,
      participants: [holder.id, item.ownerId],
      // You can store details in a suitable field, e.g., as part of images or a new field if needed
      details: details,
    };
    // Save transaction to the database
    const transactionRef = await db
      .collection("transactions")
      .add(transactionModel);
    if (!transactionRef.id) {
      throw new Error("Failed to create quick transaction");
    }

    let rv: Transaction = {
      id: transactionRef.id,
      item: item,
      requestor: holder,
      status: transactionModel.status,
      createdAt: transactionModel.created.seconds * 1000,
      updatedAt: transactionModel.updated.seconds * 1000,
      expireAt: transactionModel.expired
        ? transactionModel.expired.seconds * 1000
        : undefined,
    };
    return rv;
  }

  async approveTransaction(owner: User, id: string): Promise<Transaction> {
    const data = await this._transactionById(id);
    // Logic to approve a transaction
    if (data.status !== TransactionStatus.Pending) {
      throw new Error(
        `Transaction with id ${id} is not in pending status, current status: ${data.status}`,
      );
    }
    // if the item is not owned by the owner, throw an error
    const item = await this.itemService.itemById(owner, data.itemId);
    if (!item) {
      throw new Error(`Item with id ${data.itemId} not found`);
    }
    if (item.ownerId !== owner.id) {
      throw new Error(
        `Owner with id ${owner.id} is not the owner of item with id ${data.itemId}`,
      );
    }

    const emailDetail: EmailDetail = {
      subject: `Transaction Approved for Item: ${item.name}`,
      body: `Your transaction request for item ${item.name} has been approved by ${owner.nickname}. Please proceed with the next steps.`,
    };
    const rv = await this._updateTransaction(
      id,
      TransactionStatus.Approved,
      owner,
      item,
      data,
      emailDetail,
    );
    return rv;
  }

  async cancelTransaction(user: User, id: string): Promise<boolean> {
    return this._cancelTransaction(user, id, false);
  }

  /**
   * List incomplete borrow requests for a book.
   * Visible only to the book owner and current holder; others get an empty page.
   */
  async incompleteRequestsByItem(
    user: User,
    itemId: string,
    limit: number = 5,
    offset: number = 0,
  ): Promise<IncompleteRequestsPage> {
    const item = await this.itemService.itemById(user, itemId, true);
    if (!item) {
      throw new Error(`Item with id ${itemId} not found`);
    }

    const isOwner = item.ownerId === user.id;
    const isHolder = this.itemService.isHolder(item, user);
    if (!isOwner && !isHolder) {
      return { requests: [], totalCount: 0 };
    }

    const safeLimit = Math.max(1, Math.min(limit ?? 5, 50));
    const safeOffset = Math.max(0, offset ?? 0);

    const transactionsMap = await this._transactionsNotStatus(
      itemId,
      null,
      INCOMPLETE_EXCLUDED_STATUSES,
    );
    const entries = Array.from(transactionsMap.entries());
    const totalCount = entries.length;
    const page = entries.slice(safeOffset, safeOffset + safeLimit);

    const requests: IncompleteRequest[] = [];
    for (const [id, data] of page) {
      // Use lightweight profile load — full userById/updateCache can throw for
      // incomplete user docs (missing id) via category path lookups.
      const requestor = await this.userService.userModelById(data.requestorId);
      if (!requestor?.email && !requestor?.nickname) {
        continue;
      }
      requests.push({
        id,
        requestorName: requestor.nickname || requestor.email || "Unknown",
        requestorEmail: requestor.email || "",
        createdAt: data.created.seconds * 1000,
        updatedAt: data.updated.seconds * 1000,
      });
    }

    return { requests, totalCount };
  }

  /**
   * Owner-only soft-delete of a single incomplete request (marks CANCELLED).
   */
  async deleteIncompleteRequest(user: User, id: string): Promise<boolean> {
    const data = await this._transactionById(id);
    const item = await this.itemService.itemById(user, data.itemId, true);
    if (!item) {
      throw new Error(`Item with id ${data.itemId} not found`);
    }
    if (item.ownerId !== user.id) {
      throw new Error(
        `User with id ${user.id} is not the owner of item with id ${data.itemId}`,
      );
    }
    if (
      INCOMPLETE_EXCLUDED_STATUSES.includes(data.status as TransactionStatus)
    ) {
      throw new Error(
        `Transaction with id ${id} is not an incomplete request, current status: ${data.status}`,
      );
    }
    return this._cancelTransaction(user, id, false);
  }

  /**
   * Owner-only batch soft-delete of incomplete requests.
   */
  async deleteIncompleteRequests(
    user: User,
    ids: string[],
  ): Promise<boolean> {
    if (!ids || ids.length === 0) {
      throw new Error("No request ids provided");
    }
    // Deduplicate while preserving order
    const uniqueIds = Array.from(new Set(ids));
    for (const id of uniqueIds) {
      await this.deleteIncompleteRequest(user, id);
    }
    return true;
  }

  async _cancelTransaction(
    user: User,
    id: string,
    expired: boolean,
  ): Promise<boolean> {
    const data = await this._transactionById(id);
    // Logic to approve a transaction
    if (
      data.status == TransactionStatus.Completed ||
      data.status == TransactionStatus.Cancelled ||
      data.status == TransactionStatus.Expired
    ) {
      throw new Error(
        `Transaction with id ${id} is not in open status, current status: ${data.status}`,
      );
    }
    // either owner and requestor can cancel the transaction
    // if the item is not owned by the owner, throw an error
    // Bypass content rating check to avoid case where user cannot cancel a transaction if item not visible.
    const item = await this.itemService.itemById(user, data.itemId, true);
    if (!item) {
      throw new Error(`Item with id ${data.itemId} not found`);
    }

    if (
      !expired &&
      data.requestorId !== user.id &&
      item.ownerId !== user.id &&
      data.receiverId !== user.id
    ) {
      throw new Error(
        `User with id ${user.id} is not the requestor receiver or owner of item with id ${data.itemId}`,
      );
    }
    let owner: User = user;
    if (item.ownerId !== user.id) {
      let ownerRv = await this.userService.userById(item.ownerId);
      if (!ownerRv) {
        throw new Error(`Owner with id ${item.ownerId} not found`);
      }
      owner = ownerRv;
    }
    const finalStatus = expired
      ? TransactionStatus.Expired
      : TransactionStatus.Cancelled;

    const emailDetail: EmailDetail = {
      subject: `Transaction Cancelled for Item: ${item.name}`,
      body: `Your transaction request for item ${item.name} has been cancelled by ${user.nickname}.`,
    };
    const rv = await this._updateTransaction(
      id,
      finalStatus,
      owner,
      item,
      data,
      emailDetail,
    );
    if (!rv) {
      throw new Error(`Failed to cancel transaction with id ${id}`);
    }
    // remove all chained transactions
    if (rv.id) {
      const chainedTransactions = await db
        .collection("transactions")
        .where("parentTransactionId", "==", rv.id)
        .get();
      for (const doc of chainedTransactions.docs) {
        await this._updateTransaction(
          doc.id,
          finalStatus,
          owner,
          item,
          data,
          null,
        );
      }
    }
    return true;
  }

  async _updateTransaction(
    id: string,
    status: TransactionStatus,
    owner: User,
    item: Item,
    data: TransactionModel,
    emailDetail: EmailDetail | null,
  ): Promise<Transaction> {
    // Save the updated transaction to the database
    const requestor = await this.userService.userById(data.requestorId);
    if (!requestor) {
      throw new Error(`Requestor with id ${data.requestorId} not found`);
    }
    let receiver: User | null = null;

    if (data.receiverId) {
      receiver = await this.userService.userById(data.receiverId);
      if (!receiver) {
        throw new Error(`Receiver with id ${data.receiverId} not found`);
      }
    }
    const updated = Timestamp.now();
    let updateObject: Partial<TransactionModel> = {
      status,
      updated,
    };
    if (data.images) {
      updateObject.images = data.images;
    }
    if (data.gsImageUrls) {
      updateObject.gsImageUrls = data.gsImageUrls;
    }
    if (data.receiverId) {
      updateObject.receiverId = data.receiverId;
    }
    await db.collection("transactions").doc(id).update(updateObject);
    // Logic to approve a transaction
    // Notify the requestor
    let toList = [requestor.email, owner.email];
    let ccList: string[] = [];
    if (item.holderId) {
      const holder = await this.userService.userById(item.holderId);
      if (holder) {
        toList.push(holder.email);
      }
    }
    if (receiver) {
      toList.push(receiver.email);
    }
    if (emailDetail) {
      await sendNotificationViaEmail(
        toList,
        ccList,
        emailDetail.subject,
        emailDetail.body,
        "transaction/" + id,
      );
    }
    let rv: Transaction = {
      id: id,
      item: item,
      requestor: requestor,
      receiver: receiver,
      ...data,
      status: status,
      createdAt: data.created.seconds * 1000,
      updatedAt: updated.seconds * 1000,
    };
    return rv;
  }

  async transferTransaction(user: User, id: string): Promise<Transaction> {
    // Logic to transfer a transaction
    // Check if the item is Approved by owner
    const data = await this._transactionById(id);
    if (data.status !== TransactionStatus.Approved) {
      throw new Error(
        `Transaction with id ${id} is not in approved status, current status: ${data.status}`,
      );
    }
    // check if the item is holder by owner, confirm that the user is the owner or holder
    // Item always visible to owner and holder. So no need to bypass content rating check here.
    const item = await this.itemService.itemById(user, data.itemId);
    if (!item) {
      throw new Error(`Item with id ${data.itemId} not found`);
    }
    const holderId = item.holderId ? item.holderId : item.ownerId;
    if (holderId !== user.id) {
      throw new Error(
        `User with id ${user.id} is not the holder or owner of item with id ${data.itemId}`,
      );
    }
    let owner: User = user;
    if (item.ownerId !== user.id) {
      let ownerRv = await this.userService.userById(item.ownerId);
      if (!ownerRv) {
        throw new Error(`Owner with id ${item.ownerId} not found`);
      }
      owner = ownerRv;
    }

    const emailDetail: EmailDetail = {
      subject: `Transaction Transferred for Item: ${item.name}`,
      body: `Your transaction request for item ${item.name} has been transferred by ${user.nickname}.`,
    };
    const rv = await this._updateTransaction(
      id,
      TransactionStatus.Transfered,
      owner,
      item,
      data,
      emailDetail,
    );
    if (!rv) {
      throw new Error(`Failed to transfer transaction with id ${id}`);
    }
    return rv;
  }

  private async processTransactionImages(images: string[]): Promise<{
    gsImageUrls: string[] | null;
    publicImageUrls: string[] | null;
  }> {
    let gsImageUrls: string[] | null = null;
    let publicImageUrls: string[] | null = null;

    for (const image of images ?? []) {
      console.debug(`Processing image: ${image}`);
      if (image.startsWith("gs://")) {
        try {
          const publicUrl = await GetPublicUrlForGSFile(image);
          console.debug(`Public URL for image ${image}: ${publicUrl}`);
          if (!gsImageUrls) gsImageUrls = [];
          if (!publicImageUrls) publicImageUrls = [];
          publicImageUrls.push(publicUrl);
          gsImageUrls.push(image);
        } catch (error) {
          console.error(
            `Failed to get public URL for image ${image}:`,
            error,
          );
        }
      } else {
        if (!publicImageUrls) publicImageUrls = [];
        publicImageUrls.push(image);
      }
    }

    return { gsImageUrls, publicImageUrls };
  }

  private async updateItemHolderAndReload(
    item: Item,
    newHolder: User,
  ): Promise<Item> {
    const updated = await this.itemService.updateItemHolder(item.id, newHolder);
    if (!updated) {
      throw new Error(`Failed to update item holder for item with id ${item.id}`);
    }

    const updatedItem = await this.itemService.itemById(null, item.id, true);
    if (!updatedItem) {
      throw new Error(`Failed to fetch updated item with id ${item.id}`);
    }
    return updatedItem;
  }

  async receiveTransaction(
    receiver: User,
    id: string,
    images: string[],
  ): Promise<Transaction> {
    // Logic to receive a transaction
    const data = await this._transactionById(id);
    if (data.status !== TransactionStatus.Transfered) {
      throw new Error(
        `Transaction with id ${id} is not in transfered status, current status: ${data.status}`,
      );
    }
    // Authorize before mutating receiverId / holder. FaceToFace previously
    // assigned the caller unconditionally, which let any authenticated user
    // who knew the transaction id claim the item.
    if (data.locationType !== TransactionLocation.FaceToFace) {
      // Designated receiver, or requestor when none was set.
      const expectedReceiverId = data.receiverId
        ? data.receiverId
        : data.requestorId;
      if (expectedReceiverId !== receiver.id) {
        throw new Error(
          `User with id ${receiver.id} is not the receiver of transaction with id ${id}`,
        );
      }
    } else {
      // Face-to-face: only the pre-designated receiver may complete receipt
      // (includes owner-as-recipient when receiverId was set to the owner).
      if (!data.receiverId || data.receiverId !== receiver.id) {
        throw new Error(
          `User with id ${receiver.id} is not the designated receiver of transaction with id ${id}`,
        );
      }
    }

    // update the item holder to the requestor
    // Bypass content rating check, as previously there is already a transaction in place.
    const item = await this.itemService.itemById(null, data.itemId, true);
    if (!item) {
      throw new Error(`Item with id ${data.itemId} not found`);
    }

    const { gsImageUrls, publicImageUrls } =
      await this.processTransactionImages(images);

    let owner: User = receiver;
    if (item.ownerId !== receiver.id) {
      let ownerRv = await this.userService.userById(item.ownerId);
      if (!ownerRv) {
        throw new Error(`Owner with id ${item.ownerId} not found`);
      }
      owner = ownerRv;
    }

    const updatedItem = await this.updateItemHolderAndReload(item, receiver);
    const emailDetail: EmailDetail = {
      subject: `Transaction Received for Item: ${item.name}`,
      body: `Your transaction request for item ${item.name} has been received.`,
    };

    if (publicImageUrls && publicImageUrls.length > 0) {
      data.images = publicImageUrls;
    }

    if (gsImageUrls && gsImageUrls.length > 0) {
      data.gsImageUrls = gsImageUrls;
    }

    const rv = await this._updateTransaction(
      id,
      TransactionStatus.Completed,
      owner,
      updatedItem,
      data,
      emailDetail,
    );
    if (!rv) {
      throw new Error(`Failed to complete transaction with id ${id}`);
    }
    return rv;
  }

  async confirmReturn(
    owner: User,
    itemId: string,
    images: string[],
    details?: string,
  ): Promise<Transaction> {
    // Logic to confirm return of an item by owner
    const item = await this.itemService.itemById(null, itemId, true);
    if (!item) {
      throw new Error(`Item with id ${itemId} not found`);
    }
    if (item.ownerId !== owner.id) {
      throw new Error(`User with id ${owner.id} is not the owner of item with id ${itemId}`);
    }
    if (!item.holderId || item.holderId === owner.id) {
      throw new Error(`Item with id ${itemId} is not currently lent out`);
    }

    const { gsImageUrls, publicImageUrls } =
      await this.processTransactionImages(images);

    const oldHolderId = item.holderId;
    const oldHolder = await this.userService.userById(oldHolderId);
    if (!oldHolder) {
      throw new Error(`Holder with id ${oldHolderId} not found`);
    }

    const returnedItem = await this.updateItemHolderAndReload(item, owner);

    const emailDetail: EmailDetail = {
      subject: `Item Returned: ${item.name}`,
      body: `The item ${item.name} has been marked as returned by owner ${owner.nickname}.`,
    };

    const now = Timestamp.now();
    const normalizedDetails = details ?? "RETURNED";
    const transactionModel: TransactionModel = {
      requestorId: oldHolderId,
      receiverId: owner.id,
      itemId: item.id,
      participants: [owner.id, oldHolderId],
      created: now,
      updated: now,
      status: TransactionStatus.Completed,
      locationType: TransactionLocation.FaceToFace,
      details: normalizedDetails,
    };
    if (publicImageUrls && publicImageUrls.length > 0) {
      (transactionModel as any).images = publicImageUrls;
    }
    if (gsImageUrls && gsImageUrls.length > 0) {
      transactionModel.gsImageUrls = gsImageUrls;
    }

    const transactionRef = await db.collection("transactions").add(transactionModel);
    if (!transactionRef.id) {
      throw new Error("Failed to create return transaction");
    }

    // Notify participants
    const toList = [owner.email, oldHolder.email];
    await sendNotificationViaEmail(
      toList,
      [],
      emailDetail.subject,
      emailDetail.body,
      "transaction/" + transactionRef.id,
    );

    const rv: Transaction = {
      id: transactionRef.id,
      item: returnedItem,
      requestor: oldHolder,
      receiver: owner,
      status: TransactionStatus.Completed,
      details: normalizedDetails,
      createdAt: transactionModel.created.seconds * 1000,
      updatedAt: transactionModel.updated.seconds * 1000,
      images: publicImageUrls || undefined,
    };
    return rv;
  }
}
