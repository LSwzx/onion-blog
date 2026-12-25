import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { postFrontmatterSchema } from "./modules/posts/schema";

const posts = defineCollection({
  loader: glob({ pattern: "*.md", base: "./content/posts" }),
  schema: postFrontmatterSchema,
});

const projectDetails = defineCollection({
  loader: glob({ pattern: "*.md", base: "./content/projects/details" }),
});

export const collections = { posts, projectDetails };
