import {
  GATE_SESSION_KEY,
  decryptRecord,
  decryptRecordWithRawKey,
  type LogBundle,
  type StageBundle,
  type SealedRecord,
} from "../lib/vault";
import { startStage } from "./stage-player";

const root = document.querySelector<HTMLElement>("[data-records]");

if (root) {
  const denied = root.querySelector<HTMLElement>("[data-records-denied]");
  const content = root.querySelector<HTMLElement>("[data-records-content]");
  const list = root.querySelector<HTMLElement>("[data-record-list]");
  const form = root.querySelector<HTMLFormElement>("[data-final-form]");
  const input = root.querySelector<HTMLInputElement>("[data-final-input]");
  const message = root.querySelector<HTMLElement>("[data-final-message]");
  const stage = root.querySelector<HTMLElement>("[data-stage]");
  const homeUrl = root.dataset.homeUrl ?? "/";
  const logUrl = root.dataset.logUrl ?? "";
  const reelUrl = root.dataset.reelUrl ?? "";
  let finalBusy = false;

  const fetchRecord = async (url: string): Promise<SealedRecord | null> => {
    if (!url) return null;
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      return (await response.json()) as SealedRecord;
    } catch {
      return null;
    }
  };

  const deny = (): void => {
    if (content) content.hidden = true;
    if (denied) denied.hidden = false;
    window.setTimeout(() => window.location.replace(homeUrl), 1500);
  };

  const renderLogs = (bundle: LogBundle): void => {
    if (!list) return;
    list.replaceChildren();
    for (const entry of bundle.entries) {
      const article = document.createElement("article");
      article.className = "record-entry";
      const label = document.createElement("h2");
      label.className = "record-entry__id";
      label.textContent = `#${entry.id}`;
      const text = document.createElement("p");
      text.className = "record-entry__text";
      text.textContent = entry.text;
      article.append(label, text);
      list.append(article);
    }

    const challenge = document.createElement("article");
    challenge.className = "record-entry record-entry--challenge";
    const challengeLabel = document.createElement("h2");
    challengeLabel.className = "record-entry__id";
    challengeLabel.textContent = bundle.challenge.id;
    const cipher = document.createElement("p");
    cipher.className = "record-entry__cipher";
    cipher.textContent = bundle.challenge.ciphertext;
    challenge.append(challengeLabel, cipher);
    if (bundle.challenge.note) {
      const note = document.createElement("p");
      note.className = "record-entry__note";
      note.textContent = bundle.challenge.note;
      challenge.append(note);
    }
    list.append(challenge);
  };

  const load = async (): Promise<void> => {
    let rawKey = "";
    try {
      rawKey = sessionStorage.getItem(GATE_SESSION_KEY) ?? "";
    } catch {
      rawKey = "";
    }
    if (!rawKey) {
      deny();
      return;
    }
    const record = await fetchRecord(logUrl);
    if (!record) {
      deny();
      return;
    }
    const bundle = await decryptRecordWithRawKey<LogBundle>(record, rawKey);
    if (!bundle) {
      deny();
      return;
    }
    renderLogs(bundle);
    if (denied) denied.hidden = true;
    if (content) content.hidden = false;
  };

  if (form && input && message && content && stage) {
    let reelPromise: Promise<SealedRecord | null> | null = null;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (finalBusy) return;
      const word = input.value.trim().toLowerCase();
      if (!word) return;
      finalBusy = true;
      message.textContent = "";
      try {
        reelPromise ??= fetchRecord(reelUrl);
        const record = await reelPromise;
        const bundle = record ? await decryptRecord<StageBundle>(record, word) : null;
        if (!bundle) {
          message.textContent = "> access denied";
          input.select();
          return;
        }
        content.hidden = true;
        startStage(stage, bundle, homeUrl);
      } catch {
        message.textContent = "> access denied";
      } finally {
        finalBusy = false;
      }
    });
  }

  void load();
}
