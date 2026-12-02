import type { EstateSummary, UnitSummary } from "../types";
import { EMPTY_ESTATE_FILTERS, matchesFilters } from "./filters";
import { scopeForDistrict } from "./geo";
import type { NlSpec } from "./lexicon";

export type UnitSortKey =
  | "last_tx_date"
  | "reference_price"
  | "last_price"
  | "reference_net_ft_price"
  | "net_area"
  | "estate";

export type SortDirection = "asc" | "desc";

/**
 * Filters over unit rows.
 *
 * `minPrice`/`maxPrice` and the net-ft range apply to the **reference** price,
 * not the last sale. The last sale is shown alongside but is not the default
 * budget basis: filtering by it would select flats that traded recently.
 */
export interface UnitFilters {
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

export const EMPTY_FILTERS: UnitFilters = {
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

export const SORT_OPTIONS: { value: UnitSortKey; label: string }[] = [
  { value: "last_tx_date", label: "Latest sale" },
  { value: "reference_price", label: "Reference price" },
  { value: "last_price", label: "Last sold price" },
  { value: "reference_net_ft_price", label: "Reference net ft price" },
  { value: "net_area", label: "Net area" },
  { value: "estate", label: "Estate name" },
];

const SORT_KEYS: UnitSortKey[] = [
  "last_tx_date",
  "reference_price",
  "last_price",
  "reference_net_ft_price",
  "net_area",
  "estate",
];

// Old links used the transaction sort keys; map them onto the unit grain.
const LEGACY_SORTS: Record<string, UnitSortKey> = {
  date: "last_tx_date",
  price: "reference_price",
  net_ft_price: "reference_net_ft_price",
};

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

function matchesBedrooms(row: UnitSummary, bedrooms: string): boolean {
  if (!bedrooms) return true;
  // Unknown is not "no bedrooms": a bedroom filter excludes it, and the view
  // discloses the coverage rather than pretending a match.
  if (row.bedroom === null) return false;
  if (bedrooms === "4+") return row.bedroom >= 4;
  return row.bedroom === Number(bedrooms);
}

export function filterUnits(
  rows: UnitSummary[],
  filters: UnitFilters,
  estateById?: Map<string, EstateSummary>,
): UnitSummary[] {
  const needle = filters.query.trim().toLowerCase();

  return rows.filter((row) => {
    if (filters.districtId && row.district_id !== filters.districtId) {
      return false;
    }
    if (filters.regionId || filters.subregionId) {
      // Unit rows carry a district id, not a region; the geography model maps
      // the district to its parents.
      const scope = scopeForDistrict(row.district_id);
      if (filters.regionId && scope?.regionId !== filters.regionId) return false;
      if (filters.subregionId && scope?.subregionId !== filters.subregionId) {
        return false;
      }
    }
    if (filters.from && row.last_tx_date < filters.from) {
      return false;
    }
    if (filters.to && row.last_tx_date > filters.to) {
      return false;
    }
    if (!matchesBedrooms(row, filters.bedrooms)) {
      return false;
    }
    if (!withinRange(row.reference_price, filters.minPrice, filters.maxPrice)) {
      return false;
    }
    if (
      !withinRange(
        row.reference_net_ft_price,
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

export function sortUnits(
  rows: UnitSummary[],
  key: UnitSortKey,
  direction: SortDirection,
): UnitSummary[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => {
    switch (key) {
      case "reference_price":
        return compareOptional(left.reference_price, right.reference_price, factor);
      case "last_price":
        return compareOptional(left.last_price, right.last_price, factor);
      case "reference_net_ft_price":
        return compareOptional(
          left.reference_net_ft_price,
          right.reference_net_ft_price,
          factor,
        );
      case "net_area":
        return compareOptional(left.net_area, right.net_area, factor);
      case "estate":
        return (
          factor * left.estate_name_en.localeCompare(right.estate_name_en) ||
          left.last_tx_date.localeCompare(right.last_tx_date)
        );
      case "last_tx_date":
      default: {
        const byDate =
          left.last_tx_date.localeCompare(right.last_tx_date) ||
          left.estate_id.localeCompare(right.estate_id);
        return factor * byDate;
      }
    }
  });
}

export interface UnitSummaryStats {
  count: number;
  districts: number;
  medianReferencePrice: number | null;
  medianReferenceNetFtPrice: number | null;
  medianLastPrice: number | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarizeUnits(rows: UnitSummary[]): UnitSummaryStats {
  const referencePrices: number[] = [];
  const referenceNetFt: number[] = [];
  const lastPrices: number[] = [];
  const districts = new Set<string>();

  for (const row of rows) {
    if (row.reference_price !== null && row.reference_price > 0) {
      referencePrices.push(row.reference_price);
    }
    if (
      row.reference_net_ft_price !== null &&
      row.reference_net_ft_price > 0
    ) {
      referenceNetFt.push(row.reference_net_ft_price);
    }
    if (row.last_price !== null && row.last_price > 0) {
      lastPrices.push(row.last_price);
    }
    if (row.district_id) districts.add(row.district_id);
  }

  return {
    count: rows.length,
    districts: districts.size,
    medianReferencePrice: median(referencePrices),
    medianReferenceNetFtPrice: median(referenceNetFt),
    medianLastPrice: median(lastPrices),
  };
}

export function activeUnitFilterCount(filters: UnitFilters): number {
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

export interface UnitState {
  filters: UnitFilters;
  sortKey: UnitSortKey;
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

function readSort(value: string | null): UnitSortKey {
  if (!value) return "last_tx_date";
  if ((SORT_KEYS as string[]).includes(value)) return value as UnitSortKey;
  return LEGACY_SORTS[value] ?? "last_tx_date";
}

export function unitStateFromParams(search: string): UnitState {
  const params = new URLSearchParams(search);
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
    sortKey: readSort(params.get("usort")),
    direction: params.get("udir") === "asc" ? "asc" : "desc",
  };
}

export function unitStateToSearch(
  state: UnitState,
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
  // Defaults stay out of the URL: latest sale, descending.
  if (sortKey !== "last_tx_date") params.set("usort", sortKey);
  if (direction !== "desc") params.set("udir", direction);

  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Map the lexicon spec onto the Units view.
 *
 * Price slots become the **reference** basis, not the last sale. The parser is
 * shared with estate search; only the application and sort vocabulary differ.
 */
export function specToUnitFilters(spec: NlSpec): {
  state: UnitState;
  notes: string[];
} {
  const notes: string[] = [];
  let sortKey: UnitSortKey = "last_tx_date";
  let direction: SortDirection = "desc";
  const sortRequested = spec.applied.some((slot) => slot.field === "Sort");

  switch (spec.sort) {
    case "name":
      sortKey = "estate";
      direction = "asc";
      break;
    case "latest_price":
      // "Cheapest first" means the lowest reference price.
      sortKey = "reference_price";
      direction = "asc";
      break;
    case "latest_tx_date":
      sortKey = "last_tx_date";
      break;
    case "tx_count_12m":
      if (sortRequested) {
        notes.push(
          "Most active (12 months) is an estate filter, so Units sorted by latest sale",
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
