import { createHash } from "node:crypto";

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function rasterMediaType(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(png) && bytes.toString("ascii", 12, 16) === "IHDR") return "image/png";
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export function checksum(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
