import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { EstateSummary } from "../types";
import {
  filterEstates,
  paginate,
  sortEstates,
  type SortKey,
} from "../lib/estates";
import {
  districtsInScope,
  REGIONS,
  scopeForDistrict,
  scopeLabel,
  subregionById,
  subregionsInRegion,
} from "../lib/geo";
import {
  activeFilterCount,
  listMtrLines,
  listSchoolNets,
  supportsBuildingAge,
  EMPTY_ESTATE_FILTERS,
  type EstateFilters,
} from "../lib/filters";
import {
  DEFAULT_SEARCH_STATE,
  searchStateFromParams,
  searchStateToSearch,
  type SearchState,
} from "../lib/searchState";
import {
  hintSpec,
  parseQuery,
  warmEstateIndex,
  refineDirection,
  specHasUnitSlots,
  specToState,
  type NlHint,
  type NlParse,
  type NlSpec,
} from "../lib/lexicon";
import { NlSearchBox } from "./NlSearchBox";
import { formatDate, formatHkd, formatNumber } from "../lib/format";
import { wikiUrl } from "../lib/wiki";
import { isRowActivation } from "../lib/activation";

const PAGE_SIZE = 25;

const NL_ENABLED = import.meta.env.VITE_FEATURE_NL_SEARCH === "true";

/**
 * Builds the estate-name index while the browser is idle. A separate component
 * so the flag-off build drops it, and the index builder, entirely: ~59 ms for
 * 9,750 names is not work the non-NL build should ever do.
 */
function NlEstateWarmer({ estates }: { estates: EstateSummary[] }) {
  useEffect(() => {
    if (estates.length === 0) return;
    if (typeof globalThis.requestIdleCallback === "function") {
      const handle = globalThis.requestIdleCallback(() => warmEstateIndex(estates));
      return () => {
        if (typeof globalThis.cancelIdleCallback === "function") {
          globalThis.cancelIdleCallback(handle);
        }
      };
    }
    const timer = setTimeout(() => warmEstateIndex(estates), 200);
    return () => clearTimeout(timer);
  }, [estates]);
  return null;
}

interface Props {
  estates: EstateSummary[];
  onSelect: (estate: EstateSummary) => void;
  /** A sentence with unit slots belongs on the Units view. */
  onOpenUnits: (spec: NlSpec, text: string, parse: NlParse) => void;
}

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "name", label: "Name" },
  { value: "latest_price", label: "Latest price" },
  { value: "tx_count_12m", label: "Most active (12m)" },
  { value: "latest_tx_date", label: "Latest transaction" },
];

function flag(label: string, active: boolean, title: string) {
  return (
    <span
      className={`flag ${active ? "flag-on" : "flag-off"}`}
      title={title}
      aria-label={title}
    >
      {label}
    </span>
  );
}

function wikiFlag(estate: EstateSummary) {
  const url = wikiUrl(estate.wiki_title);
  if (!url) {
    return flag("W", estate.has_wiki === 1, "Has wiki data");
  }
  return (
    <a
      className={`flag flag-link ${
        estate.has_wiki === 1 ? "flag-on" : "flag-off"
      }`}
      href={url}
      target="_blank"
      rel="noreferrer"
      title="Open the Chinese Wikipedia page"
      aria-label={`Open the Wikipedia page for ${estate.estate_name_en}`}
      onClick={(event) => event.stopPropagation()}
    >
      W
    </a>
  );
}

export function EstateSearch({ estates, onSelect, onOpenUnits }: Props) {
  const [state, setState] = useState<SearchState>(() =>
    searchStateFromParams(window.location.search),
  );
  const [page, setPage] = useState(1);
  const [nlText, setNlText] = useState("");
  const [nlParse, setNlParse] = useState<NlParse | null>(null);
  const deferredQuery = useDeferredValue(state.query);
  const { filters, sort } = state;

  const subregionOptions = useMemo(
    () => subregionsInRegion(filters.regionId),
    [filters.regionId],
  );
  const districtOptions = useMemo(
    () =>
      districtsInScope({
        regionId: filters.regionId,
        subregionId: filters.subregionId,
      }),
    [filters.regionId, filters.subregionId],
  );
  const mtrLines = useMemo(() => listMtrLines(estates), [estates]);
  const schoolNets = useMemo(() => listSchoolNets(estates), [estates]);
  const filterCount = activeFilterCount(filters);
  const supportsFilters = useMemo(
    () =>
      estates.some(
        (estate) =>
          estate.mtr_lines !== undefined || estate.school_nets !== undefined,
      ),
    [estates],
  );
  // A snapshot without first-occupation dates would make the age field return
  // zero rows for any value, so it is hidden rather than misleading.
  const supportsAge = useMemo(() => supportsBuildingAge(estates), [estates]);
  const effectiveFilters = supportsFilters ? filters : EMPTY_ESTATE_FILTERS;
  const filtered = useMemo(
    () => filterEstates(estates, deferredQuery, effectiveFilters),
    [estates, deferredQuery, effectiveFilters],
  );
  const sorted = useMemo(() => sortEstates(filtered, sort), [filtered, sort]);
  const pageData = useMemo(
    () => paginate(sorted, page, PAGE_SIZE),
    [sorted, page],
  );

  useEffect(() => {
    const next = searchStateToSearch(state, window.location.search);
    if (next !== window.location.search) {
      window.history.replaceState(
        {},
        "",
        `${window.location.pathname}${next}`,
      );
    }
  }, [state]);

  useEffect(() => {
    const handlePop = () => {
      // Back/forward is a different query, so the previous disclosure is stale.
      setNlParse(null);
      setState(searchStateFromParams(window.location.search));
    };
    window.addEventListener("popstate", handlePop);
    return () => window.removeEventListener("popstate", handlePop);
  }, []);

  useEffect(() => {
    setPage(1);
  }, [deferredQuery, filters, sort]);

  const updateFilter = (patch: Partial<EstateFilters>) => {
    // A manual edit is a new query, so the previous sentence's interpretation
    // no longer describes what is on screen.
    setNlParse(null);
    setState((current) => ({
      ...current,
      filters: { ...current.filters, ...patch },
    }));
  };

  const clearAll = () => {
    setNlParse(null);
    setState(DEFAULT_SEARCH_STATE);
  };

  const submitNl = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const parse = parseQuery(text, {
      regionId: state.filters.regionId,
      estates,
    });
    setNlText(text);
    setNlParse(parse);
    // Only a parsed spec replaces the query. A refusal or an unresolved
    // sentence leaves the current result set untouched.
    if (!parse.spec || (parse.kind !== "applied" && parse.kind !== "ambiguous")) {
      return;
    }
    // A bedroom, price or area sentence is a flat query. Applying it to estate
    // cards would turn it back into a latest-transaction proxy, so the Units
    // view takes the same spec instead of silently dropping the slot.
    if (specHasUnitSlots(parse.spec)) {
      onOpenUnits(parse.spec, text, parse);
      return;
    }
    setState(specToState(parse.spec));
  };

  const applyHint = (hint: NlHint) => {
    const current = nlParse?.spec;
    if (!nlParse || !current) return;
    // A direction without a region produced region-level hints. Re-parsing the
    // same sentence with the chosen region turns "east" into East Kowloon
    // instead of silently applying all of Kowloon. Subregion hints are already
    // the answer, so they apply directly.
    if (hint.kind === "place" && hint.level === "region" && nlParse.direction) {
      const refined = refineDirection(nlParse, hint.scope.regionId, {
        estates,
      });
      if (refined.spec) {
        setNlParse(refined);
        if (specHasUnitSlots(refined.spec)) {
          onOpenUnits(refined.spec, nlText, refined);
          return;
        }
        setState(specToState(refined.spec));
        return;
      }
    }
    const next = hintSpec(current, hint);
    // Answering the place question leaves the band hints; choosing a band leaves
    // the place question open.
    const stillAsking =
      nlParse.kind === "ambiguous" &&
      next.hints.some((item) => item.kind === "place");
    const nextParse: NlParse = {
      ...nlParse,
      kind: stillAsking ? "ambiguous" : "applied",
      question: stillAsking ? nlParse.question : null,
      spec: next,
    };
    if (specHasUnitSlots(next)) {
      onOpenUnits(next, nlText, nextParse);
      return;
    }
    setState(specToState(next));
    setNlParse(nextParse);
  };

  const chips: { label: string; clear: () => void }[] = [];
  if (filters.regionId || filters.subregionId || filters.districtId) {
    chips.push({
      label: scopeLabel(filters),
      // One chip for one cascade: the label shows the most specific level, and
      // clearing it returns to all estates rather than silently falling back
      // to a parent that the district selection derived.
      clear: () =>
        updateFilter({ regionId: "", subregionId: "", districtId: "" }),
    });
  }
  if (filters.maxBuildingAge) {
    chips.push({
      label: `Built ≤ ${filters.maxBuildingAge} yr`,
      clear: () => updateFilter({ maxBuildingAge: "" }),
    });
  }
  if (filters.mtrLine) {
    chips.push({
      label: filters.mtrLine,
      clear: () => updateFilter({ mtrLine: "" }),
    });
  }
  if (filters.schoolNet) {
    chips.push({
      label: `School ${filters.schoolNet}`,
      clear: () => updateFilter({ schoolNet: "" }),
    });
  }

  return (
    <section className="panel" aria-label="Estate directory">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Directory</p>
          <h2>Estates</h2>
          <p className="muted">
            Browse the estate directory by name, region, subregion, district,
            MTR line, school net or building age. Bedrooms, size and price are
            properties of flats, so they live in the Units view. Open an estate
            for its price history and recent sales.
          </p>
        </div>
        <p className="result-count">
          {formatNumber(sorted.length)} estates
        </p>
      </div>

      {NL_ENABLED ? <NlEstateWarmer estates={estates} /> : null}
      {NL_ENABLED ? (
        <NlSearchBox
          text={nlText}
          onTextChange={setNlText}
          onSubmit={() => submitNl(nlText)}
          parse={nlParse}
          onHint={applyHint}
          placeholder="e.g. 太古城 near the island line"
        />
      ) : null}

      <div className="controls">
        <label className="field field-grow">
          <span>Search</span>
          <input
            type="search"
            value={state.query}
            onChange={(event) => {
              setNlParse(null);
              setState((current) => ({
                ...current,
                query: event.target.value,
              }));
            }}
            placeholder="Estate, district, or estate ID"
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span>Region</span>
          <select
            value={filters.regionId}
            onChange={(event) =>
              updateFilter({
                regionId: event.target.value,
                subregionId: "",
                districtId: "",
              })
            }
          >
            <option value="">All regions</option>
            {REGIONS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.en}
                {item.zh ? ` · ${item.zh}` : ""} (
                {formatNumber(item.estates)})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Subregion</span>
          <select
            value={filters.subregionId}
            onChange={(event) => {
              const value = event.target.value;
              // Mirror the district handler: a subregion fills its region so
              // the cascade and the URL agree before and after a reload.
              updateFilter({
                subregionId: value,
                districtId: "",
                regionId: value
                  ? (subregionById(value)?.regionId ?? "")
                  : filters.regionId,
              });
            }}
          >
            <option value="">All subregions</option>
            {subregionOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.en}
                {item.zh ? ` · ${item.zh}` : ""} (
                {formatNumber(item.estates)})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>District</span>
          <select
            value={filters.districtId}
            onChange={(event) => {
              const value = event.target.value;
              // Picking a district fills its parents so the cascade never
              // shows "All regions" above a chosen district.
              const scope = scopeForDistrict(value);
              updateFilter({
                districtId: value,
                regionId: scope?.regionId ?? filters.regionId,
                subregionId: scope?.subregionId ?? filters.subregionId,
              });
            }}
          >
            <option value="">All districts</option>
            {districtOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.en}
                {item.zh ? ` · ${item.zh}` : ""} (
                {formatNumber(item.estates)})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Sort</span>
          <select
            value={sort}
            onChange={(event) => {
              setNlParse(null);
              setState((current) => ({
                ...current,
                sort: event.target.value as SortKey,
              }));
            }}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {supportsFilters ? (
      <details className="filter-panel" open={filterCount > 0}>
        <summary>
          Filters{filterCount > 0 ? ` (${filterCount})` : ""}
        </summary>
        <div className="filter-grid">
          {supportsAge ? (
            <label className="field">
              <span>Max building age (years)</span>
              <input
                type="number"
                min="0"
                inputMode="numeric"
                value={filters.maxBuildingAge}
                onChange={(event) =>
                  updateFilter({ maxBuildingAge: event.target.value })
                }
              />
            </label>
          ) : null}
          <label className="field">
            <span>MTR line</span>
            <select
              value={filters.mtrLine}
              onChange={(event) =>
                updateFilter({ mtrLine: event.target.value })
              }
            >
              <option value="">Any line</option>
              {mtrLines.map((line) => (
                <option key={line} value={line}>
                  {line}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>School net</span>
            <select
              value={filters.schoolNet}
              onChange={(event) =>
                updateFilter({ schoolNet: event.target.value })
              }
            >
              <option value="">Any net</option>
              {schoolNets.map((net) => (
                <option key={net} value={net}>
                  {net}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted filter-hint">
          These are building attributes. To filter flats by bedrooms, sold
          price or size, open the Units view.
        </p>
      </details>
      ) : (
        <p className="muted">
          This snapshot does not include filter fields. Rebuild and republish
          it to enable filters.
        </p>
      )}

      {supportsFilters && chips.length > 0 ? (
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
          <button type="button" className="button button-quiet" onClick={clearAll}>
            Clear all
          </button>
        </div>
      ) : null}

      {sorted.length === 0 ? (
        <div className="empty-state">
          <p>No estates match these filters.</p>
          <button type="button" className="button button-quiet" onClick={clearAll}>
            Clear filters
          </button>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="estate-table">
              <thead>
                <tr>
                  <th scope="col">Estate</th>
                  <th scope="col">District</th>
                  <th scope="col">Latest transaction</th>
                  <th scope="col" className="numeric">
                    Price
                  </th>
                  <th scope="col" className="numeric">
                    Net ft price
                  </th>
                  <th scope="col" className="numeric">
                    12m tx
                  </th>
                  <th scope="col">Flags</th>
                </tr>
              </thead>
              <tbody>
                {pageData.items.map((estate) => (
                  <tr
                    key={estate.estate_id}
                    className="estate-row"
                    tabIndex={0}
                    onClick={() => onSelect(estate)}
                    onKeyDown={(event) => {
                      if (!isRowActivation(event)) return;
                      event.preventDefault();
                      onSelect(estate);
                    }}
                    aria-label={`Open ${estate.estate_name_en}`}
                  >
                    <td>
                      <span className="estate-name">
                        {estate.estate_name_en}
                      </span>
                      <span className="estate-name-zh">
                        {estate.estate_name_zh}
                      </span>
                    </td>
                    <td>{estate.district_name_en}</td>
                    <td>{formatDate(estate.latest_tx_date)}</td>
                    <td className="numeric">
                      {formatHkd(estate.latest_tx_price)}
                    </td>
                    <td className="numeric">
                      {formatHkd(estate.latest_tx_net_ft_price)}
                    </td>
                    <td className="numeric">
                      {formatNumber(estate.tx_count_12m)}
                    </td>
                    <td>
                      <span className="flags">
                        {flag(
                          "M",
                          estate.has_market === 1,
                          "Has monthly market data",
                        )}
                        {flag(
                          "T",
                          estate.has_transactions === 1,
                          "Has transactions",
                        )}
                        {wikiFlag(estate)}
                      </span>
                    </td>
                  </tr>
                ))}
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
    </section>
  );
}
