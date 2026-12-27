const getBaseUrl = () => {
  return String(import.meta.env.VITE_SERVER_URL || "").replace(/\/+$/, "");
};

/**
 * Consume an SSE POST stream from the backend.
 * Calls onDelta(text) as tokens arrive and resolves with the final `done` payload.
 */
export const streamChatRequest = async ({
  path,
  body,
  token,
  signal,
  onDelta,
}) => {
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const headers = {
    Authorization: `Bearer ${token}`,
  };
  if (!isFormData) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${getBaseUrl()}${path}`, {
    method: "POST",
    headers,
    body: isFormData ? body : JSON.stringify(body),
    signal,
  });

  const contentType = response.headers.get("content-type") || "";

  // Validation / auth / credit errors return normal JSON before SSE starts
  if (!response.ok || !contentType.includes("text/event-stream")) {
    let errorMessage = `Request failed (${response.status})`;
    try {
      const errorData = await response.json();
      if (errorData?.message) errorMessage = errorData.message;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(errorMessage);
  }

  if (!response.body) {
    throw new Error("Streaming is not supported by this browser.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let donePayload = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";

    for (const part of parts) {
      const lines = part.split("\n");
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;

        let event;
        try {
          event = JSON.parse(raw);
        } catch {
          continue;
        }

        if (event.type === "delta" && event.text) {
          if (onDelta) onDelta(event.text);
        } else if (event.type === "error") {
          throw new Error(event.message || "Streaming failed.");
        } else if (event.type === "done") {
          donePayload = event;
        }
      }
    }
  }

  if (!donePayload) {
    throw new Error("Stream ended unexpectedly. Please try again.");
  }

  return donePayload;
};
