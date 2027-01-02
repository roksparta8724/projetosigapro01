/** A failing connection must not hold the entire account menu closed forever.
 * A timed-out request cannot later publish data into the first opening. */
export async function boundedMunicipalMenuRead<T>(read: PromiseLike<T>, timeoutMs = 7000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(read),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("A consulta das permissões excedeu o tempo limite.")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
