---
title: "静态博客的主题系统：三种偏好与一次首屏之前的选择"
date: "2026-12-20"
description: "深色、浅色和跟随系统不只是三个按钮；难点在于首次绘制前就确定结果，并让系统偏好变化时实时生效。"
category: "前端"
tags: ["CSS", "主题系统", "可访问性"]
status: "published"
cover: ""
sample: true
---

这是一篇用于验证文章功能的示例文章。它总结当前站点外观层的实现方式，方便以后回看。

## 三种偏好，一个确定的结果

用户能选择的偏好有三种：跟随系统、深色、浅色。真正画到页面上时只有两种结果：深色或浅色。把“偏好”和“解析结果”分开，逻辑就不会在不同组件里各写一套。

### 首屏之前就决定

如果等页面脚本加载后再改主题，用户会先看到一帧错误颜色。因此一段很小的内联脚本放在文档头部、首次绘制之前：读取本地存储，结合系统媒体查询，立即给文档根元素写入实际主题。

```js
const saved = localStorage.getItem("onion-theme");
const preference = ["system", "dark", "light"].includes(saved) ? saved : "system";
const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
const resolved = preference === "system"
  ? (systemDark ? "dark" : "light")
  : preference;

document.documentElement.dataset.theme = resolved;
```

实际实现还会处理存储不可用、无效旧值和 `color-scheme`，并监听系统配色变化；但核心只有这一个解析函数。

## 浅色不是深色的反色

自动反转得到的浅色通常对比度失控。这里的两套颜色分别设计：

- 深色用近黑的墨绿背景，薄荷绿只出现在强调和状态上。
- 浅色用偏暖的纸色背景，文字改为深墨绿，强调色也加深以守住对比度。
- 边框、网格、阴影和选中态分别调整，而不是共用同一组透明度。

### 把强调色当作语义角色

```css
:root {
  --bg: #f3f0e7;
  --text: #10261d;
  --accent: #0c7355;
  --accent-contrast: #f5fff9;
}

:root[data-theme="dark"] {
  --bg: #06100c;
  --text: #e8f4ed;
  --accent: #77edbf;
  --accent-contrast: #052116;
}
```

组件只引用角色变量，不直接写某个主题下的具体颜色，因此以后微调配色不需要逐个组件修改。

## 动效也必须可关闭

装饰性的网格漂移、光晕和脉冲都服从两个开关：用户主动关闭装饰动效，以及系统的 `prefers-reduced-motion`。第二个是硬约束，不能被网页自己的开关覆盖。

当动效关闭时，背景、状态脉冲和页面进入动画直接停止；键盘焦点、可点击区域和功能反馈不受影响。

## 最后的检查

偏好持久化、系统变化、无刷新切换和 `prefers-reduced-motion` 都通过真实浏览器测试。对静态站点来说，这些检查比单看一段 CSS 更有意义：它们确认了页面在真实滚动、刷新和键盘操作下仍然一致。

更多背景可以看[关于本站](/about/)。这是一篇示例文章。
