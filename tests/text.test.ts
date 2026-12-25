import assert from "node:assert/strict";
import test from "node:test";
import {
  estimateReadingMinutes,
  formatChineseDate,
  formatCompactDate,
  markdownToPlainText,
} from "../src/lib/text.ts";

test("Markdown is converted to readable plain text for indexing", () => {
  const plain = markdownToPlainText(
    "## 标题\n\n这是 **重点** 与 [链接](/about/)。\n\n![示意图](/images/a.svg)\n\n```ts\nconst value = 1;\n```",
  );

  assert.match(plain, /标题/);
  assert.match(plain, /这是 重点 与 链接/);
  assert.match(plain, /示意图/);
  assert.match(plain, /const value = 1;/);
  assert.ok(!plain.includes("##"));
  assert.ok(!plain.includes("]("));
});

test("reading time has a one-minute floor and grows with content", () => {
  assert.equal(estimateReadingMinutes("短短一句话。"), 1);
  const longChinese = "这是一个用于测试阅读时间的汉字句子。".repeat(80);
  assert.ok(estimateReadingMinutes(longChinese) > 1);
  const longer = longChinese.repeat(2);
  assert.ok(estimateReadingMinutes(longer) >= estimateReadingMinutes(longChinese));
});

test("dates are formatted consistently in UTC", () => {
  assert.equal(formatChineseDate("2026-12-24"), "2026年12月24日");
  assert.equal(formatCompactDate("2026-12-24"), "2026.12.24");
  assert.equal(formatCompactDate("2026-01-02"), "2026.01.02");
});
