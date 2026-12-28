/** A minimal EventSource for Node: one long fetch, parsed into `event`/`data` messages; no reconnect, so a drop shows. */
export class SseStream {
  /** Set when the stream ended or failed without `close()`: a drop the test must report. */
  dropped: string | undefined;
  private controller = new AbortController();
  private closing = false;
  readonly done: Promise<void>;

  constructor(url: string, onMessage: (event: string, data: string, receivedAt: number) => void, onDrop: (reason: string) => void) {
    this.done = this.run(url, onMessage).catch((error: Error) => {
      if (this.closing) return;
      this.dropped = error.message;
      onDrop(error.message);
    });
  }

  private async run(url: string, onMessage: (event: string, data: string, receivedAt: number) => void): Promise<void> {
    const res = await fetch(url, { headers: { accept: "text/event-stream" }, signal: this.controller.signal });
    if (!res.ok || !res.body) throw new Error(`stream answered HTTP ${res.status}`);
    const decoder = new TextDecoder();
    let buffer = "";
    const reader = res.body.getReader();
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      const receivedAt = performance.now();
      buffer += decoder.decode(chunk, { stream: true });
      let end: number;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        let event = "message";
        const data: string[] = [];
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        if (data.length) onMessage(event, data.join("\n"), receivedAt);
      }
    }
    if (!this.closing) throw new Error("stream ended by the server");
  }

  close(): void {
    this.closing = true;
    this.controller.abort();
  }
}
