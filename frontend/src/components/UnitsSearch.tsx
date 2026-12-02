import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { EstateSummary, Manifest, UnitSummary } from "../types";
import { loadUnitSummaries } from "../lib/dashboard";
import { listDistricts, paginate } from "../lib/estates";
import {
  activeUnitFilterCount,
  EMPTY_FILTERS,
  filterUnits,
  SORT_OPTIONS,
  sortUnits,
  specToUnitFilters,
  summarizeUnits,
  unitStateFromParams,
  unitStateToSearch,
  type SortDirection,
  type UnitFilters,
  type UnitSortKey,
} from "../lib/units";
import {
  hintSpec,
  parseQuery,
  refineDirection,
  type NlHint,
  type NlParse,
  type NlSpec,
} from "../lib/lexicon";
import { NlSearchBox } from "./NlSearchBox";
import { scopeLabel } from "../lib/geo";
import {
  formatCompactHkd,
  formatDate,
  formatHkd,
  formatNumber,
} from "../lib/format";
import { EmptyNotice, InlineError, InlineLoading } from "./Status";

const PAGE_SIZE = 25;
const BEDROOM_OPTIONS = ["1", "2", "3", "4+"];
const NL_ENABLED = import.meta.env.VITE_FEATURE_NL_SEARCH === "true";

/** A sentence routed here from the Estates view. */
export interface UnitSeed {
  spec: NlSpec;
  text: string;
  parse: NlParse;
  nonce: number;
}

interface Props {
  manifest: Manifest;
  estates: EstateSummary[];
  onSelectEstate: (estate: EstateSummary) => void;
  seed: UnitSeed | null;
  onSeedConsumed: () => void;
  /** True when a legacy unit-filter link was routed here. */
  legacyNotice: boolean;
  /** Called once the notice has been shown for this load. */
  onLegacyNoticeConsumed: () => void;
}

const BASIS_LABELS: Record<string, string> = {
  estate_bedroom_band: "estate · bedroom · size",
  estate_band: "estate · size",
  district_bedroom_band: "district · bedroom · size",
  district_band: "district · size",
  subregion_band: "subregion · size",
};

function basisLabel(basis: string | null): string {
  if (!basis) return "";
  return BASIS_LABELS[basis] ?? basis.replace(/_/g, " ");
}

function rangeLabel(
  minimum: string,
  maximum: string,
  formatter: (value: number | null) => string,
): string {
  const low = minimum ? formatter(Number(minimum)) : null;
  const high = maximum ? formatter(Number(maximum)) : null;
  if (low && high) return `${low} – ${high}`;
  if (low) return `≥ ${low}`;
  return `≤ ${high}`;
}

export function UnitsSearch({
  manifest,
  estates,
  onSelectEstate,
  seed,
  onSeedConsumed,
  legacyNotice,
  onLegacyNoticeConsumed,
}: Props) {
  const initial = useMemo(
    () => unitStateFromParams(window.location.search),
    [],
  );
  const [rows, setRows] = useState<UnitSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);
  const [filters, setFilters] = useState<UnitFilters>(initial.filters);
  const [sortKey, setSortKey] = useState<UnitSortKey>(initial.sortKey);
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    initial.direction,
  );
  const [page, setPage] = useState(1);
  const [nlText, setNlText] = useState("");
  const [nlParse, setNlParse] = useState<NlParse | null>(null);
  const [notice, setNotice] = useState(legacyNotice);
  const seedNonce = useRef<number | null>(null);

  // The notice belongs to the load that carried the legacy link. Tell App once
  // it is on screen so returning to Units later does not repeat it.
  useEffect(() => {
    if (legacyNotice) onLegacyNoticeConsumed();
  }, []);

  const deferredQuery = useDeferredValue(filters.query);
  const filterCount = activeUnitFilterCount(filters);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    loadUnitSummaries(manifest)
      .then((data) => {
        if (!cancelled) setRows(data);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load unit rows.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [manifest, reloadToken]);

  const districts = useMemo(() => listDistricts(estates), [estates]);
  const estateById = useMemo(() => {
    const lookup = new Map<string, EstateSummary>();
    for (const estate of estates) lookup.set(estate.estate_id, estate);
    return lookup;
  }, [estates]);

  const activeFilters = useMemo<UnitFilters>(
    () => ({ ...filters, query: deferredQuery }),
    [filters, deferredQuery],
  );

  const filtered = useMemo(
    () =>
      rows
        ? filterUnits(rows, activeFilters, estateById)
        : [],
    [rows, activeFilters, estateById],
  );
  const sorted = useMemo(
    () => sortUnits(filtered, sortKey, sortDirection),
    [filtered, sortKey, sortDirection],
  );
  const pageData = useMemo(
    () => paginate(sorted, page, PAGE_SIZE),
    [sorted, page],
  );
  const summary = useMemo(() => summarizeUnits(filtered), [filtered]);

  const dateBounds = useMemo(() => {
    if (!rows || rows.length === 0) return { min: "", max: "" };
    let min = rows[0].last_tx_date;
    let max = rows[0].last_tx_date;
    for (const row of rows) {
      if (row.last_tx_date < min) min = row.last_tx_date;
      if (row.last_tx_date > max) max = row.last_tx_date;
    }
    return { min, max };
  }, [rows]);

  useEffect(() => {
    setPage(1);
  }, [filters, sortKey, sortDirection, deferredQuery]);

  useEffect(() => {
    const next = unitStateToSearch(
      { filters, sortKey, direction: sortDirection },
      window.location.search,
    );
    if (next !== window.location.search) {
      window.history.replaceState(
        {},
        "",
        `${window.location.pathname}${next}`,
      );
    }
  }, [filters, sortKey, sortDirection]);

  useEffect(() => {
    const handlePop = () => {
      const next = unitStateFromParams(window.location.search);
      setNlParse(null);
      setFilters(next.filters);
      setSortKey(next.sortKey);
      setSortDirection(next.direction);
    };
    window.addEventListener("popstate", handlePop);
    return () => window.removeEventListener("popstate", handlePop);
  }, []);

  const applySpec = (spec: NlSpec, parse: NlParse) => {
    const { state, notes } = specToUnitFilters(spec);
    // A new sentence supersedes the legacy-link explanation.
    setNotice(false);
    setFilters(state.filters);
    setSortKey(state.sortKey);
    setSortDirection(state.direction);
    setNlParse(
      notes.length && parse.spec
        ? {
            ...parse,
            spec: {
              ...parse.spec,
              ignored: [...parse.spec.ignored, ...notes],
            },
          }
        : parse,
    );
  };

  useEffect(() => {
    if (!seed || seedNonce.current === seed.nonce) return;
    seedNonce.current = seed.nonce;
    setNlText(seed.text);
    applySpec(seed.spec, seed.parse);
    onSeedConsumed();
  }, [seed]);

  const updateFilters = (patch: Partial<UnitFilters>) => {
    setNlParse(null);
    setNotice(false);
    setFilters((current) => ({ ...current, ...patch }));
  };

  const clearAll = () => {
    setNlParse(null);
    setNotice(false);
    setFilters(EMPTY_FILTERS);
    setSortKey("last_tx_date");
    setSortDirection("desc");
  };

  const submitNl = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const parse = parseQuery(text, { regionId: filters.regionId, estates });
    setNlText(text);
    setNlParse(parse);
    if (parse.spec && (parse.kind === "applied" || parse.kind === "ambiguous")) {
      applySpec(parse.spec, parse);
    }
  };

  const applyHint = (hint: NlHint) => {
    const current = nlParse?.spec;
    if (!nlParse || !current) return;
    if (hint.kind === "place" && hint.level === "region" && nlParse.direction) {
      const refined = refineDirection(nlParse, hint.scope.regionId, {
        estates,
      });
      if (refined.spec) {
        applySpec(refined.spec, refined);
        return;
      }
    }
    const next = hintSpec(current, hint);
    const stillAsking =
      nlParse.kind === "ambiguous" &&
      next.hints.some((item) => item.kind === "place");
    applySpec(next, {
      ...nlParse,
      kind: stillAsking ? "ambiguous" : "applied",
      question: stillAsking ? nlParse.question : null,
      spec: next,
    });
  };

  const chips: { label: string; clear: () => void }[] = [];
  if (filters.regionId || filters.subregionId || filters.districtId) {
    chips.push({
      label: scopeLabel(filters),
      clear: () =>
        updateFilters({ regionId: "", subregionId: "", districtId: "" }),
    });
  }
  if (filters.from || filters.to) {
    const from = filters.from ? formatDate(filters.from) : "any";
    const to = filters.to ? formatDate(filters.to) : "any";
    chips.push({
      label: `Last sold ${from} – ${to}`,
      clear: () => updateFilters({ from: "", to: "" }),
    });
  }
  if (filters.bedrooms) {
    chips.push({
      label: `${filters.bedrooms} bed`,
      clear: () => updateFilters({ bedrooms: "" }),
    });
  }
  if (filters.minPrice || filters.maxPrice) {
    chips.push({
      label: `Reference price ${rangeLabel(
        filters.minPrice,
        filters.maxPrice,
        formatCompactHkd,
      )}`,
      clear: () => updateFilters({ minPrice: "", maxPrice: "" }),
    });
  }
  if (filters.minNetArea || filters.maxNetArea) {
    chips.push({
      label: `Net area ${rangeLabel(
        filters.minNetArea,
        filters.maxNetArea,
        (value) => (value === null ? "" : `${formatNumber(value)} ft²`),
      )}`,
      clear: () => updateFilters({ minNetArea: "", maxNetArea: "" }),
    });
  }
  if (filters.minNetFtPrice || filters.maxNetFtPrice) {
    chips.push({
      label: `Reference net ft ${rangeLabel(
        filters.minNetFtPrice,
        filters.maxNetFtPrice,
        formatCompactHkd,
      )}`,
      clear: () => updateFilters({ minNetFtPrice: "", maxNetFtPrice: "" }),
    });
  }
  if (filters.mtrLine) {
    chips.push({
      label: filters.mtrLine,
      clear: () => updateFilters({ mtrLine: "" }),
    });
  }
  if (filters.schoolNet) {
    chips.push({
      label: `School ${filters.schoolNet}`,
      clear: () => updateFilters({ schoolNet: "" }),
    });
  }
  if (filters.maxBuildingAge) {
    chips.push({
      label: `Built ≤ ${filters.maxBuildingAge} yr`,
      clear: () => updateFilters({ maxBuildingAge: "" }),
    });
  }

  return (
    <section className="panel" aria-label="Unit search">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Units</p>
          <h2>Unit search</h2>
          <p className="muted">
            Each row is one flat with a sale in the last 24 months — not one
            sale event, and not a listing. The reference price is a
            comparable-based estimate for that flat's type and area — not an
            asking price and not a valuation. The row also shows what that
            flat last sold for; a flat shown here is not implied to be
            available.
          </p>
        </div>
        <p className="result-count">{formatNumber(sorted.length)} units</p>
      </div>

      {notice ? (
        <p className="nl-note nl-note-target" role="status">
          This link carried unit filters (price, size or bedrooms), so it opened
          the Units view. Estate view links use building attributes only.
        </p>
      ) : null}

      {NL_ENABLED ? (
        <NlSearchBox
          text={nlText}
          onTextChange={setNlText}
          onSubmit={() => submitNl(nlText)}
          parse={nlParse}
          onHint={applyHint}
          targetNote="Applied to Units — reference prices are comparable estimates, not listings."
          placeholder="e.g. 2 bedroom under 6m in Sha Tin"
        />
      ) : null}

      {loading ? <InlineLoading label="Loading units…" /> : null}

      {error && !loading ? (
        <InlineError
          title="Units are unavailable"
          message={error}
          onRetry={() => setReloadToken((value) => value + 1)}
        />
      ) : null}

      {rows && !loading && !error && rows.length === 0 ? (
        <EmptyNotice title="This snapshot has no unit rows">
          <p>
            The snapshot has no unit-grain rows, so there is nothing to filter.
            Rebuild the snapshot from the analytics marts.
          </p>
        </EmptyNotice>
      ) : null}

      {rows && rows.length > 0 && !loading && !error ? (
        <>
          <div className="controls">
            <label className="field field-grow">
              <span>Search</span>
              <input
                type="search"
                value={filters.query}
                onChange={(event) => updateFilters({ query: event.target.value })}
                placeholder="Estate, district, or estate ID"
                autoComplete="off"
              />
            </label>
            <label className="field">
              <span>District</span>
              <select
                value={filters.districtId}
                onChange={(event) => {
                  // A district fully determines its parents, so clear a region
                  // or subregion that came from an earlier sentence.
                  updateFilters({
                    districtId: event.target.value,
                    regionId: "",
                    subregionId: "",
                  });
                }}
              >
                <option value="">All districts</option>
                {districts.map((district) => (
                  <option key={district.id} value={district.id}>
                    {district.nameEn}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>From</span>
              <input
                type="date"
                value={filters.from}
                min={dateBounds.min}
                max={dateBounds.max}
                onChange={(event) => updateFilters({ from: event.target.value })}
              />
            </label>
            <label className="field">
              <span>To</span>
              <input
                type="date"
                value={filters.to}
                min={dateBounds.min}
                max={dateBounds.max}
                onChange={(event) => updateFilters({ to: event.target.value })}
              />
            </label>
          </div>

          <details className="filter-panel" open={filterCount > 0}>
            <summary>
              Filters{filterCount > 0 ? ` (${filterCount})` : ""}
            </summary>
            <div className="filter-grid">
              <label className="field">
                <span>Bedrooms</span>
                <select
                  value={filters.bedrooms}
                  onChange={(event) =>
                    updateFilters({ bedrooms: event.target.value })
                  }
                >
                  <option value="">Any</option>
                  {BEDROOM_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Min reference price (HKD)</span>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={filters.minPrice}
                  onChange={(event) =>
                    updateFilters({ minPrice: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Max reference price (HKD)</span>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={filters.maxPrice}
                  onChange={(event) =>
                    updateFilters({ maxPrice: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Min net area (ft²)</span>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={filters.minNetArea}
                  onChange={(event) =>
                    updateFilters({ minNetArea: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Max net area (ft²)</span>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={filters.maxNetArea}
                  onChange={(event) =>
                    updateFilters({ maxNetArea: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Min reference net ft price</span>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={filters.minNetFtPrice}
                  onChange={(event) =>
                    updateFilters({ minNetFtPrice: event.target.value })
                  }
                />
              </label>
              <label className="field">
                <span>Max reference net ft price</span>
                <input
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={filters.maxNetFtPrice}
                  onChange={(event) =>
                    updateFilters({ maxNetFtPrice: event.target.value })
                  }
                />
              </label>
            </div>
            <p className="muted filter-hint">
              About 15% of rows lack a bedroom value and about 2% lack a usable
              area, so a bedroom or price filter excludes them rather than
              treating them as a match.
            </p>
          </details>

          {chips.length > 0 ? (
            <div className="filter-chips" aria-label="Active filters">
              {chips.map((chip, index) => (
                <button
                  key={`${chip.label}-${index}`}
                  type="button"
                  className="filter-chip"
                  onClick={chip.clear}
                >
                  {chip.label} <span aria-hidden="true">×</span>
                </button>
              ))}
              <button
                type="button"
                className="button button-quiet"
                onClick={clearAll}
              >
                Clear all
              </button>
            </div>
          ) : null}

          <div className="stat-row">
            <div className="stat-tile">
              <p className="stat-label">Matching</p>
              <p className="stat-value">{formatNumber(summary.count)}</p>
              <p className="stat-note">
                {formatNumber(summary.districts)} districts · median last sold{" "}
                {formatHkd(summary.medianLastPrice)}
              </p>
            </div>
            <div className="stat-tile">
              <p className="stat-label">Median reference price</p>
              <p className="stat-value stat-value-small">
                {formatHkd(summary.medianReferencePrice)}
              </p>
              <p className="stat-note">Comparable estimate, matching rows</p>
            </div>
            <div className="stat-tile">
              <p className="stat-label">Median reference net ft price</p>
              <p className="stat-value">
                {formatHkd(summary.medianReferenceNetFtPrice)}
              </p>
              <p className="stat-note">Comparable estimate per square foot</p>
            </div>
            <div className="stat-tile">
              <p className="stat-label">Sort</p>
              <div className="sort-inline">
                <select
                  aria-label="Sort units"
                  value={sortKey}
                  onChange={(event) =>
                    setSortKey(event.target.value as UnitSortKey)
                  }
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="button"
                  onClick={() =>
                    setSortDirection((current) =>
                      current === "asc" ? "desc" : "asc",
                    )
                  }
                >
                  {sortDirection === "asc" ? "Ascending" : "Descending"}
                </button>
              </div>
            </div>
          </div>

          {sorted.length === 0 ? (
            <EmptyNotice title="No units match these filters">
              <button
                type="button"
                className="button button-quiet"
                onClick={clearAll}
              >
                Clear filters
              </button>
            </EmptyNotice>
          ) : (
            <>
              <div className="table-wrap">
                <table className="estate-table">
                  <thead>
                    <tr>
                      <th scope="col">Estate</th>
                      <th scope="col">District</th>
                      <th scope="col" className="numeric">
                        <span className="th-with-help">
                          Reference price
                          <span
                            className="info-tip"
                            tabIndex={0}
                            role="note"
                            aria-describedby="reference-price-help"
                          >
                            <span aria-hidden="true">?</span>
                            <span
                              className="info-tip-text"
                              role="tooltip"
                              id="reference-price-help"
                            >
                              Reference price = median net-ft price of
                              similar sales in the last 24 months × this
                              unit&apos;s net area. Comparables use the most
                              specific segment with at least 5 sales (estate +
                              bedroom + area band, then wider), shown in the
                              Similar sales column. It is an estimate, not an asking
                              price or valuation; the last sale is shown
                              separately.
                            </span>
                          </span>
                        </span>
                      </th>
                      <th scope="col">
                        <span className="th-with-help">
                          Similar sales
                          <span
                            className="info-tip"
                            tabIndex={0}
                            role="note"
                            aria-describedby="similar-sales-help"
                          >
                            <span aria-hidden="true">?</span>
                            <span
                              className="info-tip-text"
                              role="tooltip"
                              id="similar-sales-help"
                            >
                              Number of similar sales used to estimate the
                              reference price. The basis is the most specific
                              segment with at least 5 sales: estate + bedrooms +
                              size band, then estate + size band, district +
                              bedrooms + size band, district + size band, or
                              subregion + size band.
                            </span>
                          </span>
                        </span>
                      </th>
                      <th scope="col" className="numeric">
                        Last sold
                      </th>
                      <th scope="col" className="numeric">
                        Net area
                      </th>
                      <th scope="col" className="numeric">
                        Bedrooms
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageData.items.map((row, index) => {
                      const estate = estateById.get(row.estate_id);
                      const noArea = row.net_area === null || row.net_area <= 0;
                      return (
                        <tr
                          key={`${row.estate_id}-${row.last_tx_date}-${(pageData.page - 1) * PAGE_SIZE + index}`}
                          className={estate ? "estate-row" : ""}
                          tabIndex={estate ? 0 : undefined}
                          onClick={() => estate && onSelectEstate(estate)}
                          onKeyDown={(event) => {
                            if (
                              estate &&
                              (event.key === "Enter" || event.key === " ")
                            ) {
                              event.preventDefault();
                              onSelectEstate(estate);
                            }
                          }}
                        >
                          <td>
                            <span className="estate-name">
                              {row.estate_name_en}
                            </span>
                          </td>
                          <td>{row.district_name_en}</td>
                          <td className="numeric">
                            {row.reference_price === null
                              ? "—"
                              : formatHkd(row.reference_price)}
                          </td>
                          <td
                            title={
                              row.reference_basis && row.comp_count !== null
                                ? `Comparable basis: ${(row.reference_basis ?? "").replace(/_/g, " ")}${row.comp_from && row.comp_to ? ` (${formatDate(row.comp_from)} – ${formatDate(row.comp_to)})` : ""}`
                                : noArea
                                  ? "The unit has no usable net area, so the median cannot be scaled"
                                  : "No similar sales in the segment"
                            }
                          >
                            {row.comp_count === null
                              ? noArea
                                ? "No usable area"
                                : "No estimate"
                              : `${formatNumber(row.comp_count)} sales`}
                            {row.comp_count !== null ? (
                              <span className="cell-note">
                                {basisLabel(row.reference_basis)}
                              </span>
                            ) : null}
                          </td>
                          <td
                            className="numeric"
                            title={
                              row.last_net_ft_price === null
                                ? undefined
                                : `${formatHkd(row.last_net_ft_price)}/ft² · ${formatNumber(row.sale_count_24m)} sale${row.sale_count_24m === 1 ? "" : "s"} in 24m`
                            }
                          >
                            {formatHkd(row.last_price)}
                            <span className="cell-note">
                              {formatDate(row.last_tx_date)}
                            </span>
                          </td>
                          <td className="numeric">
                            {row.net_area === null
                              ? "—"
                              : `${formatNumber(row.net_area)} ft²`}
                          </td>
                          <td className="numeric">
                            {formatNumber(row.bedroom)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="pagination" aria-label="Pagination">
                <button
                  type="button"
                  className="button"
                  disabled={pageData.page === 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {pageData.page} of {pageData.totalPages}
                </span>
                <button
                  type="button"
                  className="button"
                  disabled={pageData.page === pageData.totalPages}
                  onClick={() =>
                    setPage((current) =>
                      Math.min(pageData.totalPages, current + 1),
                    )
                  }
                >
                  Next
                </button>
              </div>
            </>
          )}
        </>
      ) : null}
    </section>
  );
}
