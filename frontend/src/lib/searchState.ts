import type { SortKey } from "./estates";
import { EMPTY_ESTATE_FILTERS, type EstateFilters } from "./filters";
import { subregionById, scopeForDistrict } from "./geo";

/** Estate-search state. Unit filters live in `transactions.ts`. */
export interface SearchState {
  query: string;
  sort: SortKey;
  filters: EstateFilters;
}

export const DEFAULT_SEARCH_STATE: SearchState = {
  query: "",
  sort: "tx_count_12m",
  filters: EMPTY_ESTATE_FILTERS,
};

const SORTS: SortKey[] = [
  "name",
  "latest_price",
  "tx_count_12m",
  "latest_tx_date",
];

/**
 * Params the estate view owns.
 *
 * Unit-only params (price, area, bedrooms, dates) are deliberately not listed:
 * the estate view neither reads nor deletes them, so switching tabs keeps the
 * other view's filters. A link with unit params and no `view` is routed to the
 * Units view before this runs.
 */
const PARAM_KEYS = [
  "q",
  "sort",
  "region",
  "subregion",
  "district",
  "mtr",
  "school",
  "maxAge",
] as const;

function readSort(value: string | null): SortKey {
  return value && (SORTS as string[]).includes(value)
    ? (value as SortKey)
    : DEFAULT_SEARCH_STATE.sort;
}

export function searchStateFromParams(search: string): SearchState {
  const params = new URLSearchParams(search);
  const districtId = params.get("district") ?? "";
  const subregionParam = params.get("subregion") ?? "";
  // The most specific valid segment in the URL wins, so a contradictory but
  // valid combination resolves to a consistent scope instead of an empty
  // result set. Unknown ids are passed through unchanged; the UI then shows a
  // control with no matching option, which is deliberate: it surfaces a bad
  // link rather than silently rewriting it.
  const derived = districtId ? scopeForDistrict(districtId) : null;
  const subregionRegion = subregionParam
    ? subregionById(subregionParam)?.regionId
    : undefined;
  return {
    query: params.get("q") ?? "",
    sort: readSort(params.get("sort")),
    filters: {
      regionId:
        derived?.regionId ?? subregionRegion ?? params.get("region") ?? "",
      subregionId: derived?.subregionId ?? subregionParam,
      districtId,
      mtrLine: params.get("mtr") ?? "",
      schoolNet: params.get("school") ?? "",
      maxBuildingAge: params.get("maxAge") ?? "",
    },
  };
}

export function searchStateToSearch(
  state: SearchState,
  baseSearch = "",
): string {
  const params = new URLSearchParams(baseSearch);
  for (const key of PARAM_KEYS) params.delete(key);

  if (state.query.trim()) params.set("q", state.query);
  if (state.sort !== DEFAULT_SEARCH_STATE.sort) {
    params.set("sort", state.sort);
  }
  const filters = state.filters;
  if (filters.regionId) params.set("region", filters.regionId);
  if (filters.subregionId) params.set("subregion", filters.subregionId);
  if (filters.districtId) params.set("district", filters.districtId);
  if (filters.mtrLine) params.set("mtr", filters.mtrLine);
  if (filters.maxBuildingAge) params.set("maxAge", filters.maxBuildingAge);
  if (filters.schoolNet) params.set("school", filters.schoolNet);

  const query = params.toString();
  return query ? `?${query}` : "";
}
