/**
 * Runs `task` for every item with at most `limit` running at once and resolves with the results in item order.
 * Used for photo uploads: one at a time is slow with many TPHs, but all at once splits a weak field connection so
 * thin that requests time out.
 */
export const mapWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await task(items[index], index)
    }
  }
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker))
  return results
}
