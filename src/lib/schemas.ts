import { z } from "zod";

const nonEmptyText = z.string().trim().min(1);

const urlSchema = z.string().trim().refine(
  (value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  },
  { message: "必须是有效的 http(s) URL" },
);

const hrefSchema = z.string().trim().refine(
  (value) =>
    value.startsWith("/") ||
    value.startsWith("#") ||
    value.startsWith("https://") ||
    value.startsWith("http://"),
  { message: "必须以 /、# 或 http(s):// 开头" },
);

const actionSchema = z.object({
  label: nonEmptyText,
  href: hrefSchema,
  external: z.boolean().optional(),
});

export const themePreferenceSchema = z.enum(["system", "dark", "light"]);

export const siteSchema = z.object({
  name: nonEmptyText,
  wordmark: nonEmptyText,
  description: nonEmptyText,
  url: urlSchema,
  base: z
    .string()
    .regex(/^\/(?:[a-zA-Z0-9._~-]+\/)*$/, "必须以 / 开头、以 / 结尾，且不能包含空路径段"),
  language: nonEmptyText,
  startYear: z
    .number()
    .int()
    .min(2000)
    .refine((value) => value <= new Date().getFullYear() + 1, {
      // Evaluate per parse rather than at module initialization: a Worker
      // isolate can evaluate modules before its runtime clock is available.
      message: "startYear 不能晚于当前年份的下一年",
    }),
  repository: urlSchema,
});

export const profileSchema = z.object({
  displayName: nonEmptyText,
  handle: nonEmptyText,
  avatar: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || value.startsWith("/") || /^https?:\/\//.test(value),
      { message: "avatar 必须为空、站内绝对路径或 http(s) URL" },
    ),
  bio: nonEmptyText,
  direction: nonEmptyText,
  skills: z.array(nonEmptyText).max(32),
  status: nonEmptyText,
});

export const socialSchema = z.object({
  items: z
    .array(
      z.object({
        label: nonEmptyText,
        handle: z.string().trim().optional(),
        url: urlSchema,
        icon: z.enum(["github", "link"]),
      }),
    )
    .min(1),
});

export const themeSchema = z.object({
  defaultMode: themePreferenceSchema,
  decorativeEffects: z.boolean(),
});

export const homepageSchema = z.object({
  eyebrow: nonEmptyText,
  title: nonEmptyText,
  titleAccent: nonEmptyText,
  description: nonEmptyText,
  primaryAction: actionSchema,
  secondaryAction: actionSchema,
  principles: z
    .array(
      z.object({
        index: z.string().regex(/^\d{2}$/, "index 必须是两位数字，如 01"),
        title: nonEmptyText,
        description: nonEmptyText,
      }),
    )
    .min(1)
    .max(6),
});

export const footerSchema = z.object({
  tagline: nonEmptyText,
});

export const seoSchema = z.object({
  titleTemplate: z.string().trim().min(1).refine((value) => value.includes("%s"), {
    message: "titleTemplate 必须包含 %s 占位符",
  }),
  defaultTitle: nonEmptyText,
  description: nonEmptyText,
  twitterCard: z.enum(["summary", "summary_large_image"]),
});

export const commentsSchema = z
  .object({
    enabled: z.boolean(),
    provider: z.literal("giscus"),
    repo: z.string().trim().max(120),
    repoId: z.string().trim().max(160),
    category: z.string().trim().max(80),
    categoryId: z.string().trim().max(160),
    mapping: z.enum(["pathname", "url", "title", "og:title", "specific", "number"]),
    strict: z.enum(["0", "1"]),
    reactionsEnabled: z.enum(["0", "1"]),
    emitMetadata: z.enum(["0", "1"]),
    inputPosition: z.enum(["top", "bottom"]),
    theme: z.string().trim().min(1).max(80),
    lang: z.string().trim().min(2).max(20),
  })
  .superRefine((value, context) => {
    if (!value.enabled) {
      return;
    }
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value.repo)) {
      context.addIssue({ code: "custom", path: ["repo"], message: "启用 Giscus 时 repo 必须是 owner/name" });
    }
    if (!value.repoId) {
      context.addIssue({ code: "custom", path: ["repoId"], message: "启用 Giscus 时必须填写 repoId" });
    }
    if (!value.category) {
      context.addIssue({ code: "custom", path: ["category"], message: "启用 Giscus 时必须填写 Discussion 分类名称" });
    }
    if (!value.categoryId) {
      context.addIssue({ code: "custom", path: ["categoryId"], message: "启用 Giscus 时必须填写 categoryId" });
    }
  });
