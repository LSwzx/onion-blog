import { giscusScriptAttributes, type GiscusSettings } from "../lib/comments";

const root = document.querySelector<HTMLElement>("[data-comments]");

if (root) {
  const gate = root.querySelector<HTMLElement>("[data-comments-gate]");
  const button = root.querySelector<HTMLButtonElement>("[data-comments-load]");
  const mount = root.querySelector<HTMLElement>("[data-comments-mount]");
  const status = root.querySelector<HTMLElement>("[data-comments-status]");
  const rawConfig = root.dataset.giscusConfig;

  let settings: GiscusSettings | null = null;
  try {
    settings = rawConfig ? (JSON.parse(rawConfig) as GiscusSettings) : null;
  } catch {
    settings = null;
  }

  if (gate && button && mount && status && settings) {
    const fail = (message: string): void => {
      root.dataset.commentsState = "error";
      mount.hidden = true;
      mount.replaceChildren();
      gate.hidden = false;
      button.disabled = false;
      button.textContent = "重试加载评论";
      status.hidden = false;
      status.textContent = message;
    };

    button.addEventListener("click", () => {
      if (root.dataset.commentsState === "loading" || root.dataset.commentsState === "loaded") {
        return;
      }
      root.dataset.commentsState = "loading";
      button.disabled = true;
      button.textContent = "正在加载评论…";
      status.hidden = false;
      status.textContent = "正在请求 giscus.app 加载评论区…";
      mount.hidden = false;
      gate.hidden = true;

      const script = document.createElement("script");
      script.src = "https://giscus.app/client.js";
      script.async = true;
      script.crossOrigin = "anonymous";
      for (const [name, value] of Object.entries(giscusScriptAttributes(settings))) {
        script.setAttribute(name, value);
      }
      script.addEventListener("load", () => {
        root.dataset.commentsState = "loaded";
        status.hidden = true;
        status.textContent = "";
      });
      script.addEventListener("error", () => {
        fail("评论区脚本加载失败，请检查网络后重试。在点击加载前不会产生第三方请求。");
      });
      mount.appendChild(script);
    });
  }
}
