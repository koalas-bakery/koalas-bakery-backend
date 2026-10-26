interface Env {
  FRONTEND: Fetcher;
  REVALIDATION_SECRET: string;
}

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS = [250, 1000] as const;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export async function invalidateMenu(env: Env): Promise<void> {
  if (!env.FRONTEND) {
    throw new Error("FRONTEND service binding is missing.");
  }

  if (!env.REVALIDATION_SECRET) {
    throw new Error("REVALIDATION_SECRET is missing.");
  }

  let lastError: unknown;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const response = await env.FRONTEND.fetch(
        "https://frontend.internal/api/revalidate",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.REVALIDATION_SECRET}`,
          },
          signal: AbortSignal.timeout(5000),
        },
      );

      if (!response.ok) {
        throw new Error(
          `Cache invalidation failed with HTTP ${response.status}.`,
        );
      }

      const result: unknown = await response.json();

      if (
        typeof result !== "object" ||
        result === null ||
        !("success" in result) ||
        result.success !== true
      ) {
        throw new Error("Invalid revalidation response.");
      }

      return;
    } catch (error: unknown) {
      lastError = error;

      if (attempt < MAX_ATTEMPTS - 1) {
        await sleep(RETRY_DELAYS[attempt]);
      }
    }
  }

  throw lastError;
}

export async function safelyInvalidateMenu(env: Env): Promise<void> {
  try {
    await invalidateMenu(env);
  } catch (error: unknown) {
    console.error("Menu cache invalidation failed:", error);
  }
}
