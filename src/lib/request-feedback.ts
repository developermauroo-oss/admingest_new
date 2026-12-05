export function requestSignal(timeoutMs = 30_000, signal?: AbortSignal): AbortSignal {
  const deadline = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

export async function waitForResponse<T>(request: Promise<T>, timeoutMs = 30_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException("Se agotó el tiempo de espera.", "TimeoutError")), timeoutMs);
  });
  try {
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export function isUnconfirmedResponse(error: unknown): boolean {
  return error instanceof TypeError ||
    error instanceof SyntaxError ||
    (error instanceof Error && error.name === "TimeoutError");
}

export function requestErrorMessage(error: unknown, fallback: string, unconfirmed?: string): string {
  if (unconfirmed && isUnconfirmedResponse(error)) return unconfirmed;
  if (error instanceof Error && error.name === "TimeoutError") {
    return "El servidor tardó demasiado en responder. Vuelve a intentarlo.";
  }
  if (error instanceof TypeError || error instanceof SyntaxError) return fallback;
  return error instanceof Error ? error.message : fallback;
}
