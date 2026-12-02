/** Read and write the query parameters used for deep links and view state. */

export function estateIdFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get("estate");
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function withEstateParam(
  search: string,
  estateId: string | null,
): string {
  const params = new URLSearchParams(search);
  if (estateId) {
    params.set("estate", estateId);
  } else {
    params.delete("estate");
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** View tabs that persist in the URL. */
export type ViewParam =
  | "overview"
  | "estates"
  | "units"
  | "trends"
  | "map"
  | "catalogue";

const VIEW_PARAMS: ViewParam[] = [
  "overview",
  "estates",
  "units",
  "trends",
  "map",
  "catalogue",
];

/**
 * Params that only the unit view can apply.
 *
 * They are the old estate-search params for price/area/bedrooms (plus the unit
 * date range and sort). A bookmarked link that still carries them predates the
 * grain split, so it opens Units instead of silently misapplying them to
 * estate cards.
 */
export const UNIT_PARAMS = [
  "minPrice",
  "maxPrice",
  "minNetFtPrice",
  "maxNetFtPrice",
  "minNetArea",
  "maxNetArea",
  "bedrooms",
  "from",
  "to",
  "usort",
  "udir",
] as const;

export function hasUnitFilters(search: string): boolean {
  const params = new URLSearchParams(search);
  return UNIT_PARAMS.some((key) => params.has(key));
}

/**
 * Which search view a URL asks for, and whether it came from a legacy unit link.
 *
 * An explicit `view` always wins. Without one, unit-filter params imply Units
 * for backwards compatibility; otherwise the caller keeps its default view.
 */
export function searchViewFromSearch(
  search: string,
): { view: ViewParam; legacy: boolean } | null {
  const params = new URLSearchParams(search);
  const view = params.get("view");
  if (view && (VIEW_PARAMS as string[]).includes(view)) {
    return { view: view as ViewParam, legacy: false };
  }
  if (hasUnitFilters(search)) return { view: "units", legacy: true };
  return null;
}

export function withViewParam(
  search: string,
  view: ViewParam | null,
): string {
  const params = new URLSearchParams(search);
  if (view) {
    params.set("view", view);
  } else {
    params.delete("view");
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}
