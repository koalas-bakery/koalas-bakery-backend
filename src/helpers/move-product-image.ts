export default async function moveProductImage(env, tempKey) {
  if (!/^tmp\/[0-9a-f-]+\.webp$/i.test(tempKey)) {
    throw new Error("INVALID_IMAGE_KEY");
  }

  const source = await env.BUCKET.get(tempKey);

  if (!source) {
    throw new Error("IMAGE_NOT_FOUND");
  }

  if (source.size <= 0 || source.size > 1024 * 1024) {
    throw new Error("INVALID_IMAGE_SIZE");
  }

  const contentType = source.httpMetadata?.contentType;

  if (contentType !== "image/webp") {
    throw new Error("INVALID_IMAGE_TYPE");
  }

  const permanentKey = `products/${crypto.randomUUID()}.webp`;

  await env.BUCKET.put(permanentKey, source.body, {
    httpMetadata: {
      ...source.httpMetadata,
      cacheControl: "public, max-age=31536000", // 1 year
    },
  });

  const permanentObject = await env.BUCKET.head(permanentKey);

  if (!permanentObject) {
    throw new Error("IMAGE_MOVE_FAILED");
  }

  return permanentKey;
}
