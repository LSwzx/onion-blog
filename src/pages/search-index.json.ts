import type { APIRoute } from "astro";
import { collectSearchRecords } from "../modules";

export const prerender = true;

export const GET: APIRoute = async () => {
  const records = await collectSearchRecords();

  return new Response(JSON.stringify(records), {
    headers: {
      "content-type": "application/json; charset=utf-8",
    },
  });
};
