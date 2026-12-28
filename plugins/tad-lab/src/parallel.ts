const AT_ONCE = 4;

/**
 * Works through the items, four at a time. Before each one it asks `mayStart`, and stops handing
 * out work once that says no. Returns the results of the items that were started, in order.
 */
export async function workInParallel<Item, Result>(
  items: Item[],
  mayStart: () => boolean,
  work: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const waiting = [...items.entries()];
  const results = new Map<number, Result>();
  const worker = async () => {
    while (mayStart()) {
      const next = waiting.shift();
      if (!next) return;
      const [index, item] = next;
      results.set(index, await work(item));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return [...results].sort(([a], [b]) => a - b).map(([, result]) => result);
}
