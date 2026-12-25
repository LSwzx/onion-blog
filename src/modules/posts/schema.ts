import { z } from "zod";
import { isoDate, labelText, localAssetPath, longText, slugText } from "../../lib/content-schema";

export const postStatusSchema = z.enum(["draft", "published"]);

export const postFrontmatterSchema = z
  .object({
    title: z.string().trim().min(1, "标题不能为空").max(120, "标题不能超过 120 个字符"),
    date: isoDate,
    updated: isoDate.optional(),
    description: longText,
    category: labelText,
    tags: z.array(labelText).max(20, "标签不能超过 20 个").default([]),
    status: postStatusSchema,
    cover: localAssetPath.default(""),
    seoTitle: z.string().trim().min(1).max(120).optional(),
    seoDescription: z.string().trim().min(1).max(300).optional(),
    sample: z.boolean().default(false),
  })
  .superRefine((value, context) => {
    if (value.updated && value.updated < value.date) {
      context.addIssue({
        code: "custom",
        path: ["updated"],
        message: "updated 不能早于 date",
      });
    }

    if (new Set(value.tags).size !== value.tags.length) {
      context.addIssue({
        code: "custom",
        path: ["tags"],
        message: "标签不能重复",
      });
    }
  });

export const postRelIdSchema = slugText;
