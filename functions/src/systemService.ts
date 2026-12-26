import { db, GetPublicUrlForGSFile } from "./platform";
import {
  CategoryMap,
  CategoryMapInput,
  HostConfig,
  HostConfigInput,
} from "./generated/graphql";

const SYSTEM_DB = db.collection("system");
const REQUEST_EMAIL_TEMPLATE_TYPES = ["borrow"] as const;

type RequestEmailTemplateData = {
  type: (typeof REQUEST_EMAIL_TEMPLATE_TYPES)[number];
  subject: string;
  content: string;
};

function validateRequestEmailTemplate(
  value: unknown,
  legacy: { subject?: unknown; content?: unknown } = {},
): RequestEmailTemplateData {
  const template =
    value === undefined || value === null
      ? {}
      : typeof value === "object" && !Array.isArray(value)
        ? value
        : null;

  if (!template) {
    throw new TypeError("requestEmailTemplate must be an object");
  }

  const type =
    "type" in template && typeof template.type !== "undefined"
      ? template.type
      : "borrow";
  const subject =
    "subject" in template && typeof template.subject !== "undefined"
      ? template.subject
      : legacy.subject ?? "";
  const content =
    "content" in template && typeof template.content !== "undefined"
      ? template.content
      : legacy.content ?? "";

  if (
    typeof type !== "string" ||
    !REQUEST_EMAIL_TEMPLATE_TYPES.includes(
      type as RequestEmailTemplateData["type"],
    )
  ) {
    throw new TypeError(`Unsupported requestEmailTemplate type: ${String(type)}`);
  }
  if (typeof subject !== "string" || typeof content !== "string") {
    throw new TypeError(
      "requestEmailTemplate subject and content must be strings",
    );
  }

  return {
    type: type as RequestEmailTemplateData["type"],
    subject,
    content,
  };
}

export class SystemService {
  constructor() {
    // initialization for category maps if needed
    SYSTEM_DB.doc("category")
      .get()
      .then((categoryMapsRef) => {
        if (!categoryMapsRef.exists) {
          categoryMapsRef.ref.set({});
        }
      });
  }
  async getHostConfig(): Promise<HostConfig> {
    const hostConfigRef = await SYSTEM_DB.doc("hostConfig").get();
    let hostConfig: HostConfig;
    if (hostConfigRef.exists === false) {
      const defaultHostConfig: HostConfig = {
        aboutUsText: "Welcome to our platform!",
        chatLink: "https://chat.example.com", // provide default values here
        splashScreenText: "",
        splashScreenImageUrl: null,
        itemShareMessageTemplates: [],
        requestEmailTemplate: {
          type: "borrow",
          subject: "",
          content: "",
        },
        itemIndexJsonUrl: "",
        itemIndexLastBuildTime: new Date(),
      };
      hostConfig = await this._updateHostConfig(defaultHostConfig);
    } else {
      const data = hostConfigRef.data();
      hostConfig = data as HostConfig;
      hostConfig.splashScreenImageUrl = data?.splashScreenImageUrl || null;
      hostConfig.splashScreenText = data?.splashScreenText || "";
      hostConfig.itemShareMessageTemplates = Array.isArray(
        data?.itemShareMessageTemplates,
      )
        ? data.itemShareMessageTemplates
        : [];
      hostConfig.requestEmailTemplate = validateRequestEmailTemplate(
        data?.requestEmailTemplate,
        {
          subject: data?.requestEmailSubjectTemplate,
          content: data?.requestEmailContentTemplate,
        },
      );
      hostConfig.itemIndexJsonUrl = data?.itemIndexJsonUrl || null;
      hostConfig.itemIndexLastBuildTime = data?.itemIndexLastBuildTime
        ? data.itemIndexLastBuildTime * 1000
        : null;
    }
    return hostConfig;
  }

  async updateHostConfig(
    hostConfigInput: HostConfigInput,
  ): Promise<HostConfig> {
    const hostConfig: HostConfig = await this.getHostConfig();

    return this._updateHostConfig({
      ...hostConfig,
      ...hostConfigInput,
      requestEmailTemplate: hostConfigInput.requestEmailTemplate
        ? validateRequestEmailTemplate(hostConfigInput.requestEmailTemplate)
        : hostConfig.requestEmailTemplate,
    });
  }

  async _updateHostConfig(hostConfig: HostConfig): Promise<HostConfig> {
    const hostConfigRef = SYSTEM_DB.doc("hostConfig");
    hostConfig.requestEmailTemplate = validateRequestEmailTemplate(
      hostConfig.requestEmailTemplate,
    );
    console.log("Updating host config:", hostConfig);
    let updatedFields: any = hostConfig;
    if (updatedFields.splashScreenImageUrl === undefined) {
      updatedFields.splashScreenImageUrl = null;
    } else if (updatedFields.splashScreenImageUrl?.startsWith("gs://")) {
      try {
        const publicUrl = await GetPublicUrlForGSFile(
          updatedFields.splashScreenImageUrl,
        );
        updatedFields.splashScreenImageGsLink =
          updatedFields.splashScreenImageUrl;
        updatedFields.splashScreenImageUrl = publicUrl;
      } catch (error) {
        console.error("Error getting public URL for GS file:", error);
      }
    }
    if (updatedFields.itemIndexJsonUrl === undefined) {
      updatedFields.itemIndexJsonUrl = null;
    } else if (updatedFields.itemIndexJsonUrl?.startsWith("gs://")) {
      try {
        const publicUrl = await GetPublicUrlForGSFile(
          updatedFields.itemIndexJsonUrl,
        );
        updatedFields.itemIndexJsonGsLink = updatedFields.itemIndexJsonUrl;
        updatedFields.itemIndexJsonUrl = publicUrl;
      } catch (error) {
        console.error("Error getting public URL for GS file:", error);
      }
    }
    if (updatedFields.itemIndexLastBuildTime) {
      if (typeof updatedFields.itemIndexLastBuildTime === "string") {
        updatedFields.itemIndexLastBuildTime = new Date(
          updatedFields.itemIndexLastBuildTime,
        );
      } else if (!(updatedFields.itemIndexLastBuildTime instanceof Date)) {
        updatedFields.itemIndexLastBuildTime = new Date();
      }
    }
    await hostConfigRef.set(updatedFields, { merge: true });
    return this.getHostConfig();
  }
  async upsertCategoryMap(
    en: string,
    categoryMaps: CategoryMapInput[],
  ): Promise<CategoryMap[]> {
    en = en.trim().toLowerCase();
    const categoryMapsRef = await SYSTEM_DB.doc("category")
      .collection("categoryMaps")
      .doc("categoryMap");

    let categoryMapData: any = {};
    let foundEn = false;
    for (const categoryMap of categoryMaps) {
      if (categoryMap.language === "en") {
        foundEn = true;
        continue; // Skip English as it's already handled
      }
      categoryMapData[categoryMap.language] = categoryMap.value;
    }
    let updatedCategoryMaps: any = {};
    updatedCategoryMaps[en] = categoryMapData;

    await categoryMapsRef.set(updatedCategoryMaps, { merge: true });
    return categoryMaps;
  }
  async addCategoryTree(
    parentPath: string | null,
    leafCategory: string,
  ): Promise<string> {
    let newCategoryPath = "";
    if (parentPath && parentPath.trim() !== "") {
      newCategoryPath = `${parentPath}/${leafCategory}`;
    } else {
      newCategoryPath = leafCategory;
    }
    newCategoryPath = newCategoryPath.trim().toLowerCase();

    const categoryTreesRef = SYSTEM_DB.doc("category")
      .collection("categoryTrees")
      .doc("default");

    const categoryTreesDoc = await categoryTreesRef.get();
    let categoryTrees: string[] = [];
    if (categoryTreesDoc.exists) {
      const data = categoryTreesDoc.data();
      if (data && data.trees) {
        categoryTrees = data.trees;
      }
    }

    if (!categoryTrees.includes(newCategoryPath)) {
      categoryTrees.push(newCategoryPath);
      await categoryTreesRef.set({ trees: categoryTrees });
    }

    return newCategoryPath;
  }

  async getDefaultCategoryTrees(): Promise<string[]> {
    const categoryTreesRef = SYSTEM_DB.doc("category")
      .collection("categoryTrees")
      .doc("default");

    const categoryTreesDoc = await categoryTreesRef.get();
    let categoryTrees: string[] = [];
    if (categoryTreesDoc.exists) {
      const data = categoryTreesDoc.data();
      if (data && data.trees) {
        categoryTrees = data.trees;
      }
    }
    return categoryTrees;
  }

  async getAllCategoryMaps(): Promise<CategoryMap[][]> {
    const categoryMapsRef = await SYSTEM_DB.doc("category")
      .collection("categoryMaps")
      .doc("categoryMap")
      .get();

    if (!categoryMapsRef.exists) {
      return [];
    }
    const doc = categoryMapsRef.data();
    if (!doc) {
      return [];
    }
    const categoryMaps: CategoryMap[][] = [];
    for (const endKey in doc) {
      const data = doc[endKey];
      const categoryMap: [CategoryMap] = [
        {
          language: "en",
          value: endKey,
        },
      ];
      for (const key in data) {
        categoryMap.push({
          language: key,
          value: data[key],
        });
      }
      categoryMaps.push(categoryMap);
    }
    return categoryMaps;
  }
}
