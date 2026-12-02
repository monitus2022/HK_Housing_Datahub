import type { EstateSummary } from "../types";

/**
 * Static estate attributes only.
 *
 * Price, net area and bedrooms are unit attributes. They used to live here as
 * proxies over the estate's latest transaction, which made a bedroom filter
 * hide most estates and made a price range mean "the most recent sale", not
 * "a flat you could buy". Unit-level filters live in `transactions.ts`.
 */
export interface EstateFilters {
  regionId: string;
  subregionId: string;
  districtId: string;
  mtrLine: string;
  schoolNet: string;
  /** Maximum building age in years; empty means no age filter. */
  maxBuildingAge: string;
}

export const EMPTY_ESTATE_FILTERS: EstateFilters = {
  regionId: "",
  subregionId: "",
  districtId: "",
  mtrLine: "",
  schoolNet: "",
  maxBuildingAge: "",
};

function parseNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function splitList(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** First occupation within `maxAge` years. Unknown dates never match. */
function matchesBuildingAge(estate: EstateSummary, maxAge: string): boolean {
  const limit = parseNumber(maxAge);
  if (limit === null) return true;
  if (!estate.first_op_date) return false;
  const built = Date.parse(estate.first_op_date);
  if (Number.isNaN(built)) return false;
  // Calendar years would let a 5-year chip match an estate that is 5 years 11
  // months old. Milliseconds/365.25 matches the mart's own age arithmetic.
  const years = (Date.now() - built) / (365.25 * 24 * 60 * 60 * 1000);
  // A future first occupation is pre-sale, which is newer than new.
  return years <= limit;
}

export function matchesFilters(
  estate: EstateSummary,
  filters: EstateFilters,
): boolean {
  if (filters.regionId && estate.region_id !== filters.regionId) {
    return false;
  }
  if (filters.subregionId && estate.subregion_id !== filters.subregionId) {
    return false;
  }
  if (filters.districtId && estate.district_id !== filters.districtId) {
    return false;
  }
  if (!matchesBuildingAge(estate, filters.maxBuildingAge)) {
    return false;
  }
  if (
    filters.mtrLine &&
    !splitList(estate.mtr_lines).includes(filters.mtrLine)
  ) {
    return false;
  }
  if (
    filters.schoolNet &&
    !splitList(estate.school_nets).includes(filters.schoolNet)
  ) {
    return false;
  }
  return true;
}

export function activeFilterCount(filters: EstateFilters): number {
  let count = 0;
  // Location is one cascade, so it counts once regardless of depth.
  if (filters.regionId || filters.subregionId || filters.districtId) count += 1;
  if (filters.mtrLine) count += 1;
  if (filters.schoolNet) count += 1;
  if (filters.maxBuildingAge) count += 1;
  return count;
}

/** True when the snapshot carries first-occupation dates at all. */
export function supportsBuildingAge(estates: EstateSummary[]): boolean {
  return estates.some((estate) => Boolean(estate.first_op_date));
}

export function listMtrLines(estates: EstateSummary[]): string[] {
  const lines = new Set<string>();
  for (const estate of estates) {
    for (const line of splitList(estate.mtr_lines)) lines.add(line);
  }
  return [...lines].sort((left, right) => left.localeCompare(right));
}

export function listSchoolNets(estates: EstateSummary[]): string[] {
  const nets = new Set<string>();
  for (const estate of estates) {
    for (const net of splitList(estate.school_nets)) nets.add(net);
  }
  return [...nets].sort((left, right) => left.localeCompare(right));
}
