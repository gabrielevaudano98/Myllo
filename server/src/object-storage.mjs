import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export function createObjectStorage({ bucket, endpoint, region, credentials }) {
  const client = new S3Client({
    endpoint, region, credentials, forcePathStyle: true, maxAttempts: 2,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const options = () => ({ abortSignal: AbortSignal.timeout(10_000) });

  return {
    async put(key, bytes, mediaType) {
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: bytes, ContentType: mediaType, CacheControl: "private, no-store",
      }), options());
    },
    async get(key, expectedSize) {
      const requestOptions = options();
      const { Body, ContentLength } = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), requestOptions);
      if (!Body || ContentLength !== expectedSize) {
        Body?.destroy();
        throw new Error("Stored photo size differs from its metadata");
      }
      const abort = () => Body.destroy(new Error("Photo read timed out"));
      requestOptions.abortSignal.addEventListener("abort", abort, { once: true });
      if (requestOptions.abortSignal.aborted) abort();
      const chunks = [];
      let size = 0;
      try {
        for await (const chunk of Body) {
          size += chunk.length;
          if (size > expectedSize) throw new Error("Stored photo is larger than expected");
          chunks.push(chunk);
        }
        return Buffer.concat(chunks, size);
      } finally {
        requestOptions.abortSignal.removeEventListener("abort", abort);
        Body.destroy();
      }
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), options());
    },
    close() {
      client.destroy();
    },
  };
}

export function objectStorageFromEnv(env) {
  const { MYLLO_PHOTO_BUCKET: bucket, AWS_ENDPOINT_URL_S3: endpoint, AWS_REGION: region,
    AWS_ACCESS_KEY_ID: accessKeyId, AWS_SECRET_ACCESS_KEY: secretAccessKey, AWS_SESSION_TOKEN: sessionToken } = env;
  if (!bucket) return undefined;
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("Configure the Myllo S3 endpoint URL");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash
      || !region || !accessKeyId || !secretAccessKey) {
    throw new Error("Configure the Myllo S3 region and credentials with an HTTPS endpoint");
  }
  return createObjectStorage({ bucket, endpoint: url.href, region, credentials: { accessKeyId, secretAccessKey, sessionToken } });
}
