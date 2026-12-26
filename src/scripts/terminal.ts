import {
  GATE_SESSION_KEY,
  decryptRecordWithKey,
  exportKeyBase64,
  type LogBundle,
  type SealedRecord,
} from "../lib/vault";
import { startSignalLamp } from "./signal-lamp";
import type { SignalData } from "../lib/signal-core";

const root = document.querySelector<HTMLElement>("[data-terminal]");
if (root) {
  const input = root.querySelector<HTMLInputElement>("[data-terminal-input]");
  const buffer = root.querySelector<HTMLElement>("[data-terminal-buffer]");
  const error = root.querySelector<HTMLElement>("[data-device-error]");
  const lamp = root.querySelector<HTMLElement>("[data-signal-lamp]");
  const recordUrl = root.dataset.recordUrl ?? "";
  const signalUrl = root.dataset.signalUrl ?? "";
  const recordsUrl = root.dataset.recordsUrl ?? "";
  const exitUrl = root.dataset.exitUrl ?? "/";
  const handheldQuery = window.matchMedia("(hover: none) and (pointer: coarse)");
  let busy = false;
  let signal: SignalData | null = null;
  let stopLamp: (() => void) | null = null;

  const recordPromise: Promise<SealedRecord> | null = recordUrl
    ? fetch(recordUrl).then(async (response) => {
        if (!response.ok) throw new Error("record unavailable");
        return (await response.json()) as SealedRecord;
      })
    : null;

  if (input && buffer) {
    const render = (): void => {
      buffer.textContent = input.value;
    };

    const submit = async (): Promise<void> => {
      if (busy) return;
      const raw = input.value.trim();
      if (!raw) return;
      if (raw.toLowerCase() === "/exit") {
        input.value = "";
        render();
        window.location.assign(exitUrl);
        return;
      }
      if (!recordPromise) return;
      busy = true;
      try {
        const record = await recordPromise;
        const result = await decryptRecordWithKey<LogBundle>(record, raw.toUpperCase());
        if (result) {
          let storedKey = "";
          try {
            storedKey = await exportKeyBase64(result.key);
            sessionStorage.setItem(GATE_SESSION_KEY, storedKey);
          } catch {
            // If sessionStorage is unavailable, the next page will deny access cleanly.
          }
          input.value = "";
          render();
          window.location.assign(recordsUrl);
          return;
        }
      } catch {
        // A failed fetch or malformed record behaves like a rejected attempt.
      } finally {
        busy = false;
      }
      input.value = "";
      render();
      input.focus({ preventScroll: true });
    };

    input.addEventListener("input", render);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void submit();
      }
    });

    window.addEventListener("pointerdown", () => {
      input.focus({ preventScroll: true });
    });

    const syncDevice = (): void => {
      const handheld = handheldQuery.matches;
      if (error) error.hidden = handheld;
      if (lamp) lamp.hidden = !handheld;
      if (!lamp) return;
      if (handheld && signal && !stopLamp) {
        stopLamp = startSignalLamp(lamp, signal);
      } else if (!handheld && stopLamp) {
        stopLamp();
        stopLamp = null;
        lamp.classList.remove("is-lit");
      }
    };
    syncDevice();
    handheldQuery.addEventListener("change", syncDevice);

    if (lamp && signalUrl) {
      fetch(signalUrl)
        .then(async (response) => {
          if (!response.ok) throw new Error("signal unavailable");
          return (await response.json()) as SignalData;
        })
        .then((loadedSignal) => {
          signal = loadedSignal;
          syncDevice();
        })
        .catch(() => undefined);
    }

    render();
    requestAnimationFrame(() => input.focus({ preventScroll: true }));
  }
}
