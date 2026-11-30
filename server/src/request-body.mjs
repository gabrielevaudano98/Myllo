import { HttpError } from "./http-error.mjs";

export async function readBody(request, maxBytes) {
  if (Number(request.headers["content-length"]) > maxBytes) throw new HttpError(413, "body_too_large");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new HttpError(413, "body_too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}
