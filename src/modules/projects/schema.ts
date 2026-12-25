import { z } from "zod";
import {
  findDuplicateIds,
  labelText,
  localAssetPath,
  longText,
  optionalHttpUrl,
  slugText,
} from "../../lib/content-schema";

export const projectSchema = z.object({
  id: slugText,
  name: z.string().trim().min(1, "项目名不能为空").max(80, "项目名不能超过 80 个字符"),
  description: longText,
  cover: localAssetPath.default(""),
  techStack: z.array(labelText).max(16, "技术栈标签不能超过 16 个").default([]),
  github: optionalHttpUrl.default(""),
  demo: optionalHttpUrl.default(""),
  featured: z.boolean().default(false),
  hasDetailPage: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
  sample: z.boolean().default(false),
});

export const projectsFileSchema = z
  .array(projectSchema)
  .superRefine((projects, context) => {
    for (const duplicate of findDuplicateIds(projects.map((project) => project.id))) {
      context.addIssue({ code: "custom", message: `项目 id 重复：${duplicate}` });
    }
  });

export type Project = z.infer<typeof projectSchema>;
