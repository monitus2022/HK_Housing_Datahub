import type { EstateSummary, RecentTransaction } from "../types";
import { EMPTY_ESTATE_FILTERS, matchesFilters } from "./filters";
import { scopeForDistrict } from "./geo";
import type { NlSpec } from "./lexicon";

export type TransactionSortKey =
  | "date"
  | "price"
  | "net_ft_price"
  | "net_area"
  | "estate";

export type SortDirection = "asc" | "desc";

/**
 * Filters over sale rows.
 *
 * These are the unit grain: bedrooms, price, net area and net-ft price are
 * properties of the flat or its sale, not of the estate. The estate-only
 * dimensions (MTR line, school net, building age) are kept here because the
 * parser can emit them; they are applied by joining the estate summary.
 */
export interface TransactionFilters {
  query: string;
  regionId: string;
  subregionId: string;
  districtId: string;
  from: string;
  to: string;
  bedrooms: string;
  minPrice: string;
  maxPrice: string;
  minNetArea: string;
  maxNetArea: string;
  minNetFtPrice: string;
  maxNetFtPrice: string;
  mtrLine: string;
  schoolNet: string;
  maxBuildingAge: string;
}

export const EMPTY_FILTERS: TransactionFilters = {
  query: "",
  regionId: "",
  subregionId: "",
  districtId: "",
  from: "",
  to: "",
  bedrooms: "",
  minPrice: "",
  maxPrice: "",
  minNetArea: "",
  maxNetArea: "",
  minNetFtPrice: "",
  maxNetFtPrice: "",
  mtrLine: "",
  schoolNet: "",
  maxBuildingAge: "",
};

export const SORT_OPTIONS: {
  value: TransactionSortKey;
  label: string;
}[] = [
  { value: "date", label: "Sale date" },
  { value: "price", label: "Sold price" },
  { value: "net_ft_price", label: "Sold net ft price" },
  { value: "net_area", label: "Net area" },
  { value: "estate", label: "Estate name" },
];

const SORT_KEYS: TransactionSortKey[] = [
  "date",
  "price",
  "net_ft_price",
  "net_area",
  "estate",
];

function parseNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function withinRange(
  value: number | null,
  minimum: string,
  maximum: string,
): boolean {
  const low = parseNumber(minimum);
  const high = parseNumber(maximum);
  if (low === null && high === null) return true;
  // Zero and negative prices/areas are unusable source values, not matches.
  if (value === null || !Number.isFinite(value) || value <= 0) return false;
  if (low !== null && value < low) return false;
  if (high !== null && value > high) return false;
  return true;
}

function matchesBedrooms(row: RecentTransaction, bedrooms: string): boolean {
  if (!bedrooms) return true;
  // Unknown is not "no bedrooms": a bedroom filter excludes it, and the view
  // discloses the coverage rather than pretending a match.
  if (row.bedroom === null) return false;
  if (bedrooms === "4+") return row.bedroom >= 4;
  return row.bedroom === Number(bedrooms);
}

export function filterTransactions(
  rows: RecentTransaction[],
  filters: TransactionFilters,
  estateById?: Map<string, EstateSummary>,
): RecentTransaction[] {
  const needle = filters.query.trim().toLowerCase();

  return rows.filter((row) => {
    if (filters.districtId && row.district_id !== filters.districtId) {
      return false;
    }
    if (filters.regionId || filters.subregionId) {
      // Sale rows carry a district id, not a region; the geography model maps
      // the district to its parents.
      const scope = scopeForDistrict(row.district_id);
      if (filters.regionId && scope?.regionId !== filters.regionId) return false;
      if (filters.subregionId && scope?.subregionId !== filters.subregionId) {
        return false;
      }
    }
    if (filters.from && row.tx_date < filters.from) {
      return false;
    }
    if (filters.to && row.tx_date > filters.to) {
      return false;
    }
    if (!matchesBedrooms(row, filters.bedrooms)) {
      return false;
    }
    if (!withinRange(row.price, filters.minPrice, filters.maxPrice)) {
      return false;
    }
    if (
      !withinRange(
        row.net_ft_price,
        filters.minNetFtPrice,
        filters.maxNetFtPrice,
      )
    ) {
      return false;
    }
    if (!withinRange(row.net_area, filters.minNetArea, filters.maxNetArea)) {
      return false;
    }
    if (filters.mtrLine || filters.schoolNet || filters.maxBuildingAge) {
      const estate = estateById?.get(row.estate_id);
      if (!estate) return false;
      if (
        !matchesFilters(estate, {
          ...EMPTY_ESTATE_FILTERS,
          mtrLine: filters.mtrLine,
          schoolNet: filters.schoolNet,
          maxBuildingAge: filters.maxBuildingAge,
        })
      ) {
        return false;
      }
    }
    if (!needle) return true;
    // Sale rows only carry English labels; join the loaded estate summary so a
    // Chinese estate name from the parser (太古城) still finds its rows.
    const estate = estateById?.get(row.estate_id);
    return [
      row.estate_name_en,
      estate?.estate_name_en,
      estate?.estate_name_zh,
      row.district_name_en,
      estate?.district_name_zh,
      row.estate_id,
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
}

function compareOptional(
  left: number | null,
  right: number | null,
  factor: number,
): number {
  if (left === null && right === null) return 0;
  // Missing values sort last in both directions.
  if (left === null) return 1;
  if (right === null) return -1;
  return factor * (left - right);
}

export function sortTransactions(
  rows: RecentTransaction[],
  key: TransactionSortKey,
  direction: SortDirection,
): RecentTransaction[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => {
    switch (key) {
      case "price":
        return compareOptional(left.price, right.price, factor);
      case "net_ft_price":
        return compareOptional(left.net_ft_price, right.net_ft_price, factor);
      case "net_area":
        return compareOptional(left.net_area, right.net_area, factor);
      case "estate":
        return (
          factor * left.estate_name_en.localeCompare(right.estate_name_en) ||
          left.tx_date.localeCompare(right.tx_date)
        );
      case "date":
      default: {
        const byDate =
          left.tx_date.localeCompare(right.tx_date) ||
          left.estate_id.localeCompare(right.estate_id);
        return factor * byDate;
      }
    }
  });
}

export interface TransactionSummary {
  count: number;
  totalPrice: number;
  medianPrice: number | null;
  medianNetFtPrice: number | null;
  districts: number;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarizeTransactions(
  rows: RecentTransaction[],
): TransactionSummary {
  if (rows.length === 0) {
    return {
      count: 0,
      totalPrice: 0,
      medianPrice: null,
      medianNetFtPrice: null,
      districts: 0,
    };
  }

  let totalPrice = 0;
  const prices: number[] = [];
  const netFtPrices: number[] = [];
  const districts = new Set<string>();

  for (const row of rows) {
    if (row.price !== null && Number.isFinite(row.price)) {
      totalPrice += row.price;
      if (row.price > 0) prices.push(row.price);
    }
    if (
      row.net_ft_price !== null &&
      Number.isFinite(row.net_ft_price) &&
      row.net_ft_price > 0
    ) {
      netFtPrices.push(row.net_ft_price);
    }
    if (row.district_id) districts.add(row.district_id);
  }

  return {
    count: rows.length,
    totalPrice,
    medianPrice: median(prices),
    medianNetFtPrice: median(netFtPrices),
    districts: districts.size,
  };
}

export function activeTransactionFilterCount(
  filters: TransactionFilters,
): number {
  let count = 0;
  if (filters.regionId || filters.subregionId || filters.districtId) count += 1;
  if (filters.from || filters.to) count += 1;
  if (filters.bedrooms) count += 1;
  if (filters.minPrice || filters.maxPrice) count += 1;
  if (filters.minNetArea || filters.maxNetArea) count += 1;
  if (filters.minNetFtPrice || filters.maxNetFtPrice) count += 1;
  if (filters.mtrLine) count += 1;
  if (filters.schoolNet) count += 1;
  if (filters.maxBuildingAge) count += 1;
  return count;
}

export interface TransactionState {
  filters: TransactionFilters;
  sortKey: TransactionSortKey;
  direction: SortDirection;
}

const UNIT_STATE_KEYS = [
  "q",
  "region",
  "subregion",
  "district",
  "from",
  "to",
  "bedrooms",
  "minPrice",
  "maxPrice",
  "minNetFtPrice",
  "maxNetFtPrice",
  "minNetArea",
  "maxNetArea",
  "mtr",
  "school",
  "maxAge",
  "usort",
  "udir",
] as const;

export function transactionStateFromParams(search: string): TransactionState {
  const params = new URLSearchParams(search);
  const sortParam = params.get("usort");
  const sortKey: TransactionSortKey =
    sortParam && (SORT_KEYS as string[]).includes(sortParam)
      ? (sortParam as TransactionSortKey)
      : "date";
  const direction: SortDirection =
    params.get("udir") === "asc" ? "asc" : "desc";
  return {
    filters: {
      query: params.get("q") ?? "",
      regionId: params.get("region") ?? "",
      subregionId: params.get("subregion") ?? "",
      districtId: params.get("district") ?? "",
      from: params.get("from") ?? "",
      to: params.get("to") ?? "",
      bedrooms: params.get("bedrooms") ?? "",
      minPrice: params.get("minPrice") ?? "",
      maxPrice: params.get("maxPrice") ?? "",
      minNetArea: params.get("minNetArea") ?? "",
      maxNetArea: params.get("maxNetArea") ?? "",
      minNetFtPrice: params.get("minNetFtPrice") ?? "",
      maxNetFtPrice: params.get("maxNetFtPrice") ?? "",
      mtrLine: params.get("mtr") ?? "",
      schoolNet: params.get("school") ?? "",
      maxBuildingAge: params.get("maxAge") ?? "",
    },
    sortKey,
    direction,
  };
}

export function transactionStateToSearch(
  state: TransactionState,
  baseSearch = "",
): string {
  const params = new URLSearchParams(baseSearch);
  for (const key of UNIT_STATE_KEYS) params.delete(key);

  const { filters, sortKey, direction } = state;
  if (filters.query.trim()) params.set("q", filters.query);
  if (filters.regionId) params.set("region", filters.regionId);
  if (filters.subregionId) params.set("subregion", filters.subregionId);
  if (filters.districtId) params.set("district", filters.districtId);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.bedrooms) params.set("bedrooms", filters.bedrooms);
  if (filters.minPrice) params.set("minPrice", filters.minPrice);
  if (filters.maxPrice) params.set("maxPrice", filters.maxPrice);
  if (filters.minNetArea) params.set("minNetArea", filters.minNetArea);
  if (filters.maxNetArea) params.set("maxNetArea", filters.maxNetArea);
  if (filters.minNetFtPrice) params.set("minNetFtPrice", filters.minNetFtPrice);
  if (filters.maxNetFtPrice) params.set("maxNetFtPrice", filters.maxNetFtPrice);
  if (filters.mtrLine) params.set("mtr", filters.mtrLine);
  if (filters.schoolNet) params.set("school", filters.schoolNet);
  if (filters.maxBuildingAge) params.set("maxAge", filters.maxBuildingAge);
  // Defaults stay out of the URL: date, descending.
  if (sortKey !== "date") params.set("usort", sortKey);
  if (direction !== "desc") params.set("udir", direction);

  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Map the lexicon spec onto the unit view.
 *
 * The parser is shared; only the sort vocabulary differs. `most active` is an
 * estate metric (12-month transaction count), so it cannot order individual
 * sale rows — the adapter falls back to date and reports the substitution.
 */
export function specToTransactionFilters(spec: NlSpec): {
  state: TransactionState;
  notes: string[];
} {
  const notes: string[] = [];
  let sortKey: TransactionSortKey = "date";
  let direction: SortDirection = "desc";
  // The default sort is implicit; only report the substitution when the user
  // actually asked for the estate-only ordering.
  const sortRequested = spec.applied.some((slot) => slot.field === "Sort");

  switch (spec.sort) {
    case "name":
      sortKey = "estate";
      direction = "asc";
      break;
    case "latest_price":
      // "Cheapest first" is the parser label; ascending price is the match.
      sortKey = "price";
      direction = "asc";
      break;
    case "latest_tx_date":
      sortKey = "date";
      break;
    case "tx_count_12m":
      if (sortRequested) {
        notes.push(
          "Most active (12 months) is an estate filter, so Units sorted by sale date",
        );
      }
      break;
    default:
      break;
  }

  return {
    state: {
      filters: {
        query: spec.estate?.name ?? "",
        regionId: spec.filters.regionId,
        subregionId: spec.filters.subregionId,
        districtId: spec.filters.districtId,
        from: "",
        to: "",
        bedrooms: spec.filters.bedrooms,
        minPrice: spec.filters.minPrice,
        maxPrice: spec.filters.maxPrice,
        minNetArea: spec.filters.minNetArea,
        maxNetArea: spec.filters.maxNetArea,
        minNetFtPrice: spec.filters.minNetFtPrice,
        maxNetFtPrice: spec.filters.maxNetFtPrice,
        mtrLine: spec.filters.mtrLine,
        schoolNet: spec.filters.schoolNet,
        maxBuildingAge: spec.filters.maxBuildingAge,
      },
      sortKey,
      direction,
    },
    notes,
  };
}
