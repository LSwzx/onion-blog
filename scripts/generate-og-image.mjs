import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "public", "images", "og-default.png");
const channel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const site = JSON.parse(await readFile(path.join(root, "config", "site.json"), "utf8"));
const siteAddress = `${site.url}${site.base}`.replace(/^https?:\/\//, "").replace(/\/$/, "");

const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <style>
      * { box-sizing: border-box; }
      html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
      body {
        font-family: "Segoe UI Variable Display", "Segoe UI", "Microsoft YaHei", sans-serif;
        background: #06100c;
      }
      .card {
        position: relative;
        width: 1200px;
        height: 630px;
        padding: 58px 72px;
        overflow: hidden;
        color: #e8f4ed;
        background:
          linear-gradient(rgba(126, 235, 191, .055) 1px, transparent 1px),
          linear-gradient(90deg, rgba(126, 235, 191, .055) 1px, transparent 1px),
          radial-gradient(70rem 40rem at 110% 110%, rgba(50, 180, 132, .34), transparent 65%),
          #06100c;
        background-size: 48px 48px, 48px 48px, auto, auto;
      }
      .brand { display: flex; align-items: center; gap: 16px; }
      .mark {
        display: grid; place-items: center; width: 54px; height: 54px;
        border: 1px solid rgba(119, 237, 191, .5); border-radius: 19px;
        background: rgba(119, 237, 191, .1); color: #77edbf; font-size: 30px;
      }
      .brand strong { display: block; font-size: 30px; letter-spacing: -.04em; line-height: 1; }
      .brand small {
        display: block; margin-top: 8px; color: #748e80; font-family: Consolas, monospace;
        font-size: 12px; letter-spacing: .18em;
      }
      .tag {
        margin-top: 86px; color: #77edbf; font-family: Consolas, monospace;
        font-size: 16px; letter-spacing: .16em;
      }
      h1 {
        margin: 18px 0 0; max-width: 780px; font-size: 146px; font-weight: 700;
        line-height: .86; letter-spacing: -.075em;
      }
      h1 span { color: #77edbf; }
      .lead { margin: 30px 0 0 4px; color: #a8c4b6; font-size: 28px; letter-spacing: -.01em; }
      .foot {
        position: absolute; right: 72px; bottom: 51px; left: 72px;
        display: flex; justify-content: space-between; color: #748e80;
        font-family: Consolas, monospace; font-size: 14px; letter-spacing: .08em;
      }
      .rings {
        position: absolute; right: -112px; bottom: -196px; width: 590px; height: 590px;
        border: 1px solid rgba(119, 237, 191, .32); border-radius: 50%;
        box-shadow: 0 0 0 58px rgba(119, 237, 191, .035), 0 0 0 59px rgba(119, 237, 191, .16),
          0 0 0 130px rgba(119, 237, 191, .025), 0 0 0 131px rgba(119, 237, 191, .1);
      }
      .rings::after {
        position: absolute; inset: 28%; border-radius: 50%; background: rgba(119, 237, 191, .13);
        box-shadow: 0 0 80px rgba(77, 211, 157, .25); content: "";
      }
      .tag, h1, .lead { position: relative; z-index: 1; }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="brand"><span class="mark">◉</span><span><strong>onion.blog</strong><small>PERSONAL ENGINEERING NOTEBOOK</small></span></div>
      <div class="tag">NOTES / PROJECTS / LINKS</div>
      <h1>Onion<br /><span>Blog</span></h1>
      <p class="lead">技术实践 · 项目记录 · 持续搭建</p>
      <div class="rings"></div>
      <div class="foot"><span>ONION.BLOG / ENGINEERING NOTES</span><span>${siteAddress}</span></div>
    </main>
  </body>
</html>`;

const browser = await chromium.launch({ channel, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: "load" });
  await mkdir(path.dirname(output), { recursive: true });
  await page.screenshot({ path: output, type: "png" });
  console.log(`Wrote ${path.relative(root, output)}`);
} finally {
  await browser.close();
}
