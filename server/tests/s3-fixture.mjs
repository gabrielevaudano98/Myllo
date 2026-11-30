import { once } from "node:events";
import { createServer } from "node:http";
import { createObjectStorage } from "../src/object-storage.mjs";

export async function s3Fixture() {
  const bucket = "private-photos";
  const objects = new Map();
  const operations = [];
  let interrupted;
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    if (!request.headers.authorization?.startsWith("AWS4-HMAC-SHA256 Credential=myllo_ci_access/")
        || !path.startsWith(`/${bucket}/`)) {
      response.writeHead(403).end();
      return;
    }

    const key = path.slice(bucket.length + 2);
    operations.push({ key, method: request.method });
    const fail = interrupted === request.method;
    if (fail) interrupted = undefined;

    if (request.method === "PUT") {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      objects.set(key, { bytes: Buffer.concat(chunks), type: request.headers["content-type"], cache: request.headers["cache-control"] });
      response.writeHead(fail ? 403 : 200).end();
    } else if (request.method === "DELETE") {
      objects.delete(key);
      response.writeHead(fail ? 403 : 204).end();
    } else {
      const result = objects.get(key);
      if (!result) response.writeHead(404).end();
      else response.writeHead(200, {
        "Content-Type": result.type,
        "Content-Length": result.bytes.length,
      }).end(result.bytes);
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const storage = createObjectStorage({
    bucket, region: "eu-central-1", endpoint: `http://127.0.0.1:${server.address().port}`,
    credentials: { accessKeyId: "myllo_ci_access", secretAccessKey: "myllo_ci_only" },
  });
  return {
    objects, operations, storage,
    failAfterWrite: (method) => { interrupted = method; },
    async close() {
      storage.close();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
