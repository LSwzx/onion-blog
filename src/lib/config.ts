import footerJson from "../../config/footer.json";
import commentsJson from "../../config/comments.json";
import homepageJson from "../../config/homepage.json";
import profileJson from "../../config/profile.json";
import seoJson from "../../config/seo.json";
import siteJson from "../../config/site.json";
import socialJson from "../../config/social.json";
import themeJson from "../../config/theme.json";
import {
  footerSchema,
  commentsSchema,
  homepageSchema,
  profileSchema,
  seoSchema,
  siteSchema,
  socialSchema,
  themeSchema,
} from "./schemas";

type ConfigName =
  | "site"
  | "profile"
  | "social"
  | "theme"
  | "homepage"
  | "footer"
  | "seo"
  | "comments";

function parseConfig<T>(
  name: ConfigName,
  schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } },
  value: unknown,
): T {
  const result = schema.safeParse(value);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`)
      .join("\n");

    throw new Error(`配置文件 config/${name}.json 校验失败：\n${issues}`);
  }

  return result.data;
}

export const site = parseConfig("site", siteSchema, siteJson);
export const profile = parseConfig("profile", profileSchema, profileJson);
export const social = parseConfig("social", socialSchema, socialJson);
export const theme = parseConfig("theme", themeSchema, themeJson);
export const homepage = parseConfig("homepage", homepageSchema, homepageJson);
export const footer = parseConfig("footer", footerSchema, footerJson);
export const seo = parseConfig("seo", seoSchema, seoJson);
export const comments = parseConfig("comments", commentsSchema, commentsJson);

export const config = { site, profile, social, theme, homepage, footer, seo, comments };
