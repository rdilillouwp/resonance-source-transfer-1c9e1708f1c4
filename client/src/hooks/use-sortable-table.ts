import { useState, useMemo } from "react";

export type SortDirection = "asc" | "desc";

export interface SortConfig<K extends string> {
  column: K;
  direction: SortDirection;
}

export function useSortableTable<T, K extends string>(
  data: T[] | undefined,
  defaultColumn: K,
  defaultDirection: SortDirection = "desc",
  comparators: Record<K, (a: T, b: T) => number>
) {
  const [sortConfig, setSortConfig] = useState<SortConfig<K>>({
    column: defaultColumn,
    direction: defaultDirection,
  });

  const toggleSort = (column: K) => {
    setSortConfig((prev) => ({
      column,
      direction: prev.column === column && prev.direction === "desc" ? "asc" : "desc",
    }));
  };

  const sortedData = useMemo(() => {
    if (!data) return [];
    const comparator = comparators[sortConfig.column];
    if (!comparator) return data;
    const sorted = [...data].sort(comparator);
    return sortConfig.direction === "desc" ? sorted.reverse() : sorted;
  }, [data, sortConfig.column, sortConfig.direction, comparators]);

  return { sortedData, sortConfig, toggleSort };
}

export function sortIndicator<K extends string>(
  column: K,
  sortConfig: SortConfig<K>
): string {
  if (sortConfig.column !== column) return "";
  return sortConfig.direction === "asc" ? " ▲" : " ▼";
}
