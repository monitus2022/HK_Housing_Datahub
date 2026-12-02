import { describe, expect, it } from "vitest";
import type { EstateSummary, UnitSummary } from "../types";
import { DISTRICTS, scopeForDistrict } from "./geo";
import { parseQuery } from "./lexicon";
import {
  activeUnitFilterCount,
  EMPTY_FILTERS,
  filterUnits,
  sortUnits,
  specToUnitFilters,
  summarizeUnits,
  unitStateFromParams,
  unitStateToSearch,
} from "./units";

function unit(overrides: Partial<UnitSummary> = {}): UnitSummary {
  return {
    estate_id: "E-Alpha",
    estate_name_en: "Alpha Court",
    district_id: "D1",
    district_name_en: "District One",
    net_area: 400,
    bedroom: 2,
    last_tx_date: "2025-10-01",
    last_price: 5_000_000,
    last_net_ft_price: 12_000,
    sale_count_24m: 1,
    reference_price: 5_200_000,
    reference_net_ft_price: 13_000,
    reference_basis: "estate_bedroom_band",
    comp_count: 18,
    comp_from: "2023-11-01",
    comp_to: "2026-10-01",
    ...overrides,
  };
}

const rows = [
  unit(),
  unit({
    estate_id: "E-Beta",
    estate_name_en: "Beta Tower",
    district_id: "D2",
    district_name_en: "District Two",
    net_area: 800,
    bedroom: 4,
    last_tx_date: "2025-09-15",
    last_price: 8_000_000,
    reference_price: null,
    reference_net_ft_price: null,
    reference_basis: null,
    comp_count: null,
    comp_from: null,
    comp_to: null,
  }),
  unit({
    estate_id: "E-Gamma",
    estate_name_en: "Gamma House",
    district_id: "D1",
    district_name_en: "District One",
    net_area: 300,
    bedroom: null,
    last_tx_date: "2024-12-31",
    last_price: 3_000_000,
    reference_price: 3_400_000,
    reference_net_ft_price: 11_333,
    reference_basis: "subregion_band",
    comp_count: 3,
  }),
];

function estate(overrides: Partial<EstateSummary>): EstateSummary {
  return {
    estate_id: "E-Alpha",
    estate_name_zh: "屋苑",
    estate_name_en: "Alpha Court",
    region_id: "R1",
    region_name_en: "Region",
    subregion_id: "S1",
    subregion_name_en: "Subregion",
    district_id: "D1",
    district_name_en: "District One",
    district_name_zh: "地區",
    latitude: 22.3,
    longitude: 114.1,
    first_op_date: "2000-01-01",
    last_op_date: null,
    latest_tx_date: "2026-01-01",
    latest_tx_price: 5_000_000,
    latest_tx_net_ft_price: 10_000,
    latest_net_area: 400,
    latest_bedroom: 2,
    mtr_lines: "Island Line",
    school_nets: "Net 62",
    tx_count_12m: 3,
    avg_net_ft_price_12m: 10_000,
    avg_net_ft_rent_12m: null,
    latest_market_date: null,
    has_market: 0,
    has_transactions: 1,
    has_wiki: 0,
    ...overrides,
  };
}

describe("filterUnits", () => {
  it("returns everything with empty filters", () => {
    expect(filterUnits(rows, EMPTY_FILTERS)).toHaveLength(3);
  });

  it("matches estate, district, and id text case-insensitively", () => {
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, query: "alpha" }),
    ).toHaveLength(1);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, query: "district two" }),
    ).toHaveLength(1);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, query: "e-gamma" }),
    ).toHaveLength(1);
  });

  it("matches a Chinese estate name from the estate summary", () => {
    const lookup = new Map([
      ["E-Alpha", estate({ estate_name_zh: "太古城" })],
    ]);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, query: "太古城" }, lookup),
    ).toHaveLength(1);
    // Without the estate summary there is no Chinese name to match.
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, query: "太古城" }),
    ).toHaveLength(0);
  });

  it("filters by district and the latest-sale date", () => {
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, districtId: "D1" }),
    ).toHaveLength(2);
    expect(
      filterUnits(rows, {
        ...EMPTY_FILTERS,
        from: "2025-09-15",
        to: "2025-10-01",
      }),
    ).toHaveLength(2);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, from: "2025-01-01" }),
    ).toHaveLength(2);
  });

  it("matches exact bedrooms, the 4+ bucket, and excludes unknown values", () => {
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, bedrooms: "2" }),
    ).toHaveLength(1);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, bedrooms: "4+" }),
    ).toHaveLength(1);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, bedrooms: "3" }),
    ).toHaveLength(0);
  });

  it("filters on the reference price, not the last sale", () => {
    // The first row sold for 5.0M but references 5.2M; a 5.0M ceiling must
    // exclude it.
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, maxPrice: "5000000" }),
    ).toHaveLength(1);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, minPrice: "5200000" }),
    ).toHaveLength(1);
  });

  it("applies inclusive net-area and reference net-ft ranges", () => {
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, maxNetArea: "400" }),
    ).toHaveLength(2);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, minNetFtPrice: "12000" }),
    ).toHaveLength(1);
  });

  it("excludes zero and negative values when a numeric filter is active", () => {
    const zero = [unit({ reference_price: 0, reference_net_ft_price: 0, net_area: 0 })];
    expect(
      filterUnits(zero, { ...EMPTY_FILTERS, maxPrice: "1000" }),
    ).toHaveLength(0);
    expect(
      filterUnits(zero, { ...EMPTY_FILTERS, maxNetArea: "1000" }),
    ).toHaveLength(0);
  });

  it("maps a district-only row to its region and subregion", () => {
    const district = DISTRICTS[0];
    const scope = scopeForDistrict(district.id);
    expect(scope).not.toBeNull();
    const districtRows = [
      unit({ district_id: district.id }),
    ];
    expect(
      filterUnits(districtRows, {
        ...EMPTY_FILTERS,
        regionId: scope!.regionId ?? "",
      }),
    ).toHaveLength(1);
    expect(
      filterUnits(districtRows, {
        ...EMPTY_FILTERS,
        subregionId: scope!.subregionId ?? "",
      }),
    ).toHaveLength(1);
    expect(
      filterUnits(districtRows, { ...EMPTY_FILTERS, regionId: "not-a-region" }),
    ).toHaveLength(0);
  });

  it("joins the estate summary for MTR, school net and building age", () => {
    const lookup = new Map([["E-Alpha", estate({})]]);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, mtrLine: "Island Line" }, lookup),
    ).toHaveLength(1);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, mtrLine: "Tung Chung Line" }, lookup),
    ).toHaveLength(0);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, schoolNet: "Net 62" }, lookup),
    ).toHaveLength(1);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, maxBuildingAge: "5" }, lookup),
    ).toHaveLength(0);
    expect(
      filterUnits(rows, { ...EMPTY_FILTERS, mtrLine: "Island Line" }),
    ).toHaveLength(0);
  });

  it("counts filter groups", () => {
    expect(activeUnitFilterCount(EMPTY_FILTERS)).toBe(0);
    expect(
      activeUnitFilterCount({
        ...EMPTY_FILTERS,
        regionId: "10",
        subregionId: "S1",
        districtId: "D1",
        from: "2025-01-01",
        bedrooms: "2",
        minPrice: "1",
        minNetArea: "300",
        minNetFtPrice: "5000",
      }),
    ).toBe(6);
  });
});

describe("sortUnits", () => {
  it("sorts by latest sale and by reference price", () => {
    expect(
      sortUnits(rows, "last_tx_date", "desc").map((row) => row.last_tx_date),
    ).toEqual(["2025-10-01", "2025-09-15", "2024-12-31"]);
    expect(
      sortUnits(rows, "last_tx_date", "asc").map((row) => row.last_tx_date),
    ).toEqual(["2024-12-31", "2025-09-15", "2025-10-01"]);
    expect(
      sortUnits(rows, "reference_price", "asc").map(
        (row) => row.reference_price,
      ),
    ).toEqual([3_400_000, 5_200_000, null]);
  });

  it("puts missing numeric values last regardless of direction", () => {
    expect(
      sortUnits(rows, "last_price", "asc").map((row) => row.last_price),
    ).toEqual([3_000_000, 5_000_000, 8_000_000]);
  });
});

describe("summarizeUnits", () => {
  it("takes medians over matching rows", () => {
    expect(summarizeUnits(rows)).toEqual({
      count: 3,
      districts: 2,
      medianReferencePrice: 4_300_000,
      medianReferenceNetFtPrice: 12_166.5,
      medianLastPrice: 5_000_000,
    });
  });

  it("handles an empty set", () => {
    expect(summarizeUnits([])).toEqual({
      count: 0,
      districts: 0,
      medianReferencePrice: null,
      medianReferenceNetFtPrice: null,
      medianLastPrice: null,
    });
  });
});

describe("unit URL state", () => {
  it("round-trips filters and sort", () => {
    const search = unitStateToSearch({
      filters: {
        ...EMPTY_FILTERS,
        query: "Alpha",
        districtId: "D1",
        from: "2025-01-01",
        bedrooms: "2",
        minPrice: "4000000",
        maxNetArea: "700",
      },
      sortKey: "reference_price",
      direction: "asc",
    });
    const params = new URLSearchParams(search);
    expect(params.get("q")).toBe("Alpha");
    expect(params.get("usort")).toBe("reference_price");
    expect(params.get("udir")).toBe("asc");
    expect(params.has("view")).toBe(false);

    const restored = unitStateFromParams(search);
    expect(restored.filters.query).toBe("Alpha");
    expect(restored.filters.minPrice).toBe("4000000");
    expect(restored.filters.maxNetArea).toBe("700");
    expect(restored.sortKey).toBe("reference_price");
    expect(restored.direction).toBe("asc");
  });

  it("maps legacy transaction sorts", () => {
    expect(unitStateFromParams("?usort=price").sortKey).toBe(
      "reference_price",
    );
    expect(unitStateFromParams("?usort=date").sortKey).toBe("last_tx_date");
  });

  it("serializes shared filters from state and keeps unrelated params", () => {
    const search = unitStateToSearch(
      {
        filters: { ...EMPTY_FILTERS, mtrLine: "Island Line" },
        sortKey: "last_tx_date",
        direction: "desc",
      },
      "?view=units&estate=E1&mtr=Tung%20Chung%20Line",
    );
    expect(search).toBe("?view=units&estate=E1&mtr=Island+Line");
  });
});

describe("specToUnitFilters", () => {
  it("maps price slots to the reference basis", () => {
    const parse = parseQuery("2 bed under 6m 500至700尺 in Sha Tin");
    expect(parse.spec).not.toBeNull();
    const { state, notes } = specToUnitFilters(parse.spec!);
    expect(state.filters.bedrooms).toBe("2");
    expect(state.filters.maxPrice).toBe("6000000");
    expect(state.filters.minNetArea).toBe("500");
    expect(state.filters.maxNetArea).toBe("700");
    expect(state.filters.subregionId).toBeTruthy();
    expect(notes).toHaveLength(0);
    expect(state.sortKey).toBe("last_tx_date");
  });

  it("maps cheapest to ascending reference price and discloses estate-only sort", () => {
    const cheap = specToUnitFilters(parseQuery("cheapest 2 bed in TKO").spec!);
    expect(cheap.state.sortKey).toBe("reference_price");
    expect(cheap.state.direction).toBe("asc");

    const active = specToUnitFilters(parseQuery("most active in TKO").spec!);
    expect(active.state.sortKey).toBe("last_tx_date");
    expect(active.notes.join(" ")).toContain("estate filter");
  });
});
