import { z } from "zod";
import {
  findDuplicateIds,
  httpUrl,
  labelText,
  localAssetPath,
  longText,
  slugText,
} from "../../lib/content-schema";

export const friendGroupSchema = z.object({
  id: slugText,
  name: labelText,
  description: z.string().trim().max(240, "分组说明不能超过 240 个字符").default(""),
  order: z.number().int().default(0),
});

export const friendItemSchema = z.object({
  id: slugText,
  name: labelText,
  url: httpUrl,
  description: longText,
  logo: localAssetPath.default(""),
  favicon: localAssetPath.default(""),
  group: slugText,
  order: z.number().int().default(0),
});

export const friendsSchema = z
  .object({
    demo: z.boolean().default(false),
    groups: z.array(friendGroupSchema).min(1, "至少需要一个友链分组"),
    items: z.array(friendItemSchema),
  })
  .superRefine((value, context) => {
    for (const duplicate of findDuplicateIds(value.groups.map((group) => group.id))) {
      context.addIssue({ code: "custom", path: ["groups"], message: `分组 id 重复：${duplicate}` });
    }
    for (const duplicate of findDuplicateIds(value.items.map((item) => item.id))) {
      context.addIssue({ code: "custom", path: ["items"], message: `友链 id 重复：${duplicate}` });
    }

    const groupIds = new Set(value.groups.map((group) => group.id));
    value.items.forEach((item, index) => {
      if (!groupIds.has(item.group)) {
        context.addIssue({
          code: "custom",
          path: ["items", index, "group"],
          message: `引用了不存在的分组：${item.group}`,
        });
      }
    });
  });

export type FriendGroup = z.infer<typeof friendGroupSchema>;
export type FriendItem = z.infer<typeof friendItemSchema>;
export type FriendsFile = z.infer<typeof friendsSchema>;
