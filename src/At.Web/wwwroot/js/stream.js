import { CONFIG } from "./config.js";
import { setStatus } from "./dom.js";
import { state } from "./state.js";

export function connectStream(onEvent) {
  if (state.stream) {
    state.stream.close();
    state.stream = null;
  }

  const url = state.cursor ? `${CONFIG.streamUrl}?cursor=${state.cursor}` : CONFIG.streamUrl;
  const stream = new EventSource(url);
  state.stream = stream;

  setStatus("connecting", "connecting to the stream…");

  stream.addEventListener("open", () => {
    setStatus("live", "live · listening to the atmosphere");
  });

  stream.addEventListener("message", (message) => {
    let event;

    try {
      event = JSON.parse(message.data);
    } catch {
      return;
    }

    onEvent(event);
  });

  stream.addEventListener("error", () => {
    setStatus("offline", "stream lost · reconnecting…");
  });
}
