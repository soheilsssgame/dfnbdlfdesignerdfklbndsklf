const originalFetch = globalThis.fetch;
const imageFixture = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7Z0AAAAASUVORK5CYII=",
  "base64",
).toString("base64");

globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (url.hostname !== "mock-provider.example")
    return originalFetch(input, init);
  if (url.pathname.endsWith("/models"))
    return Response.json({
      data: [{ id: "mock-image-1" }, { id: "mock-chat-1" }],
    });
  if (url.pathname.endsWith("/images/generations"))
    return Response.json({ data: [{ b64_json: imageFixture }] });
  if (url.pathname.endsWith("/chat/completions"))
    return Response.json({
      choices: [{ message: { content: "Mock response" } }],
    });
  return Response.json(
    { error: { message: "Unknown mock endpoint" } },
    { status: 404 },
  );
};
