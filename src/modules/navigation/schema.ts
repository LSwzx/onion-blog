import { z } from "zod";
import {
  findDuplicateIds,
  httpUrl,
  labelText,
  localAssetPath,
  longText,
  slugText,
} from "../../lib/content-schema";

export const navigationGroupSchema = z.object({
  id: slugText,
  name: labelText,
  description: z.string().trim().max(240, "分类说明不能超过 240 个字符").default(""),
  order: z.number().int().default(0),
});

export const navigationItemSchema = z.object({
  id: slugText,
  name: labelText,
  url: httpUrl,
  icon: localAssetPath.default(""),
  description: longText,
  keywords: z.array(labelText).max(12, "关键词不能超过 12 个").default([]),
  group: slugText,
  order: z.number().int().default(0),
});

export const navigationSchema = z
  .object({
    demo: z.boolean().default(false),
    groups: z.array(navigationGroupSchema).min(1, "至少需要一个导航分类"),
    items: z.array(navigationItemSchema),
  })
  .superRefine((value, context) => {
    for (const duplicate of findDuplicateIds(value.groups.map((group) => group.id))) {
      context.addIssue({ code: "custom", path: ["groups"], message: `分类 id 重复：${duplicate}` });
    }
    for (const duplicate of findDuplicateIds(value.items.map((item) => item.id))) {
      context.addIssue({ code: "custom", path: ["items"], message: `导航 id 重复：${duplicate}` });
    }

    const groupIds = new Set(value.groups.map((group) => group.id));
    value.items.forEach((item, index) => {
      if (!groupIds.has(item.group)) {
        context.addIssue({
          code: "custom",
          path: ["items", index, "group"],
          message: `引用了不存在的分类：${item.group}`,
        });
      }

      if (new Set(item.keywords).size !== item.keywords.length) {
        context.addIssue({
          code: "custom",
          path: ["items", index, "keywords"],
          message: "关键词不能重复",
        });
      }
    });
  });

export type NavigationGroup = z.infer<typeof navigationGroupSchema>;
export type NavigationItem = z.infer<typeof navigationItemSchema>;
export type NavigationFile = z.infer<typeof navigationSchema>;
