import { z } from "zod";

export const labelText = z.string().trim().min(1, "不能为空").max(40, "不能超过 40 个字符");
export const longText = z.string().trim().min(1, "不能为空").max(500, "不能超过 500 个字符");
export const slugText = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "只能使用小写字母、数字与单个连字符");
export const localAssetPath = z
  .string()
  .trim()
  .refine(
    (value) =>
      value === "" ||
      (value.startsWith("/") &&
        !value.startsWith("//") &&
        !value.includes("..") &&
        !/[\\?#]/.test(value)),
    { message: "必须是站内绝对路径（以 / 开头，不含 ..、反斜杠、查询串或锚点），或留空" },
  );

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export const httpUrl = z
  .string()
  .trim()
  .refine(isHttpUrl, { message: "必须是有效的 http(s) URL" });
export const optionalHttpUrl = z
  .string()
  .trim()
  .refine((value) => value === "" || isHttpUrl(value), {
    message: "必须留空或是有效的 http(s) URL",
  });

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const isoDate = z
  .string()
  .refine(isCalendarDate, { message: "必须是真实存在的 YYYY-MM-DD 日期" });

export function parseContent<S extends z.ZodType>(
  schema: S,
  value: unknown,
  source: string,
): z.output<S> {
  const result = schema.safeParse(value);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("\n");

    throw new Error(`内容校验失败（${source}）：\n${issues}`);
  }

  return result.data;
}

export function findDuplicateIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const id of ids) {
    if (seen.has(id)) {
      duplicates.add(id);
    }
    seen.add(id);
  }

  return [...duplicates];
}
