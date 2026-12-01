import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "node:http";

/** Serves one compiled browser fixture at a loopback secure origin. */
export async function serveFixture(
  code: string,
  isolated = false,
  assetsDir?: string,
) {
  const bundle = Buffer.from(code);
  const server = createServer((request, response) => {
    if (isolated) {
      response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    }
    if (request.url === "/fixture.js") {
      response
        .writeHead(200, { "content-type": "text/javascript" })
        .end(bundle);
    } else if (
      assetsDir &&
      request.url &&
      /^\/[\w.-]+\.js$/.test(request.url)
    ) {
      void readFile(join(assetsDir, request.url.slice(1))).then(
        (body) =>
          response
            .writeHead(200, { "content-type": "text/javascript" })
            .end(body),
        () => response.writeHead(404).end(),
      );
    } else if (request.url === "/") {
      response
        .writeHead(200, { "content-type": "text/html" })
        .end(
          '<!doctype html><body><script type="module" src="/fixture.js"></script></body>',
        );
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture server port.");
  return {
    url: "http://127.0.0.1:" + address.port + "/",
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
