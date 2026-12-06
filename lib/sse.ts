// Server-Sent Events helper: a streaming HTTP response the server writes to as work happens.
// Wire format for each event:
//   event: <name>\n
//   data: <json>\n
//   \n

const KEEPALIVE_MS = 10_000;

export interface SseStream {
  response: Response;
  send: (event: string, data: unknown) => void;
  close: () => void;
}

export function createSseStream(): SseStream {
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let closed = false;
  let keepalive: ReturnType<typeof setInterval> | undefined;

  const write = (text: string) => {
    if (closed || !controller) return;
    try {
      controller.enqueue(encoder.encode(text));
    } catch {
      // The browser disconnected. Stop writing; the server-side work keeps going.
      closed = true;
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      // Lines starting with ":" are SSE comments: ignored by clients, but they stop
      // proxies from closing a connection that looks idle during long Gemini calls.
      keepalive = setInterval(() => write(": ping\n\n"), KEEPALIVE_MS);
    },
    cancel() {
      closed = true;
      clearInterval(keepalive);
    },
  });

  return {
    response: new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no", // tells proxies like nginx not to buffer the stream
      },
    }),
    send: (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    close: () => {
      clearInterval(keepalive);
      if (!closed && controller) {
        closed = true;
        controller.close();
      }
    },
  };
}
