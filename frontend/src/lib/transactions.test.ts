import { describe, expect, it } from "vitest";
import type { EstateSummary, RecentTransaction } from "../types";
import { DISTRICTS, scopeForDistrict } from "./geo";
import { parseQuery } from "./lexicon";
import {
  activeTransactionFilterCount,
  EMPTY_FILTERS,
  filterTransactions,
  sortTransactions,
  specToTransactionFilters,
  summarizeTransactions,
  transactionStateFromParams,
  transactionStateToSearch,
} from "./transactions";

function tx(
  date: string,
  estate: string,
  district: string,
  price: number | null,
  netFtPrice: number | null,
  netArea: number | null = 400,
  bedroom: number | null = 2,
): RecentTransaction {
  return {
    tx_date: date,
    price,
    net_ft_price: netFtPrice,
    estate_id: `E-${estate}`,
    estate_name_en: estate,
    district_id: district,
    district_name_en: `District ${district}`,
    area: netArea,
    net_area: netArea,
    bedroom,
  };
}

function estate(overrides: Partial<EstateSummary>): EstateSummary {
  return {
    estate_id: "E-Alpha Court",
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

const rows = [
  tx("2025-10-01", "Alpha Court", "A", 5000000, 12000),
  tx("2025-09-15", "Beta Tower", "B", 8000000, null),
  tx("2024-12-31", "Gamma House", "A", null, 9000),
];

describe("filterTransactions", () => {
  it("returns everything with empty filters", () => {
    expect(filterTransactions(rows, EMPTY_FILTERS)).toHaveLength(3);
  });

  it("matches estate, district, and id text case-insensitively", () => {
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, query: "alpha" }),
    ).toHaveLength(1);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, query: "district b" }),
    ).toHaveLength(1);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, query: "e-gamma" }),
    ).toHaveLength(1);
  });

  it("matches a Chinese estate name from the estate summary", () => {
    const lookup = new Map([
      ["E-Alpha Court", estate({ estate_name_zh: "太古城" })],
    ]);
    expect(
      filterTransactions(
        rows,
        { ...EMPTY_FILTERS, query: "太古城" },
        lookup,
      ),
    ).toHaveLength(1);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, query: "太古城" }),
    ).toHaveLength(0);
  });

  it("filters by district and inclusive date range", () => {
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, districtId: "A" }),
    ).toHaveLength(2);
    expect(
      filterTransactions(rows, {
        ...EMPTY_FILTERS,
        from: "2025-09-15",
        to: "2025-10-01",
      }),
    ).toHaveLength(2);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, from: "2025-01-01" }),
    ).toHaveLength(2);
  });
});

describe("sortTransactions", () => {
  it("sorts by date descending and ascending", () => {
    expect(
      sortTransactions(rows, "date", "desc").map((row) => row.tx_date),
    ).toEqual(["2025-10-01", "2025-09-15", "2024-12-31"]);
    expect(
      sortTransactions(rows, "date", "asc").map((row) => row.tx_date),
    ).toEqual(["2024-12-31", "2025-09-15", "2025-10-01"]);
  });

  it("puts missing numeric values last regardless of direction", () => {
    expect(
      sortTransactions(rows, "net_ft_price", "asc").map(
        (row) => row.net_ft_price,
      ),
    ).toEqual([9000, 12000, null]);
    expect(
      sortTransactions(rows, "price", "desc").map((row) => row.price),
    ).toEqual([8000000, 5000000, null]);
  });
});

describe("summarizeTransactions", () => {
  it("counts rows and districts, sums prices, and takes the median net ft price", () => {
    expect(summarizeTransactions(rows)).toEqual({
      count: 3,
      totalPrice: 13000000,
      medianPrice: 6500000,
      medianNetFtPrice: 10500,
      districts: 2,
    });
  });

  it("handles an empty set", () => {
    expect(summarizeTransactions([])).toEqual({
      count: 0,
      totalPrice: 0,
      medianPrice: null,
      medianNetFtPrice: null,
      districts: 0,
    });
  });

  it("uses the lower and upper middle values for an even count", () => {
    const even = [
      tx("2025-01-01", "A", "A", 1, 10000),
      tx("2025-01-02", "B", "A", 1, 12000),
      tx("2025-01-03", "C", "A", 1, 14000),
      tx("2025-01-04", "D", "A", 1, 16000),
    ];
    expect(summarizeTransactions(even).medianNetFtPrice).toBe(13000);
  });
});


describe("unit filters", () => {
  const mixed = [
    tx("2025-10-01", "Alpha Court", "A", 5000000, 12000, 400, 2),
    tx("2025-09-15", "Beta Tower", "B", 8000000, 16000, 800, 4),
    tx("2025-09-01", "Gamma House", "A", 3000000, 9000, 300, null),
  ];

  it("matches exact bedrooms, the 4+ bucket, and excludes unknown values", () => {
    expect(
      filterTransactions(mixed, { ...EMPTY_FILTERS, bedrooms: "2" }),
    ).toHaveLength(1);
    expect(
      filterTransactions(mixed, { ...EMPTY_FILTERS, bedrooms: "4+" }),
    ).toHaveLength(1);
    // Unknown is not a match: null bedrooms are excluded by a bedroom filter.
    expect(
      filterTransactions(mixed, { ...EMPTY_FILTERS, bedrooms: "1" }),
    ).toHaveLength(0);
  });

  it("applies inclusive sold-price, net-area and net-ft ranges", () => {
    expect(
      filterTransactions(mixed, {
        ...EMPTY_FILTERS,
        minPrice: "5000000",
        maxPrice: "5000000",
      }),
    ).toHaveLength(1);
    expect(
      filterTransactions(mixed, { ...EMPTY_FILTERS, maxNetArea: "400" }),
    ).toHaveLength(2);
    expect(
      filterTransactions(mixed, { ...EMPTY_FILTERS, minNetFtPrice: "15000" }),
    ).toHaveLength(1);
  });

  it("excludes zero and negative values when a numeric filter is active", () => {
    const rows = [tx("2025-01-01", "Zero", "A", 0, 0, 0)];
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, maxPrice: "1000" }),
    ).toHaveLength(0);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, maxNetArea: "1000" }),
    ).toHaveLength(0);
  });

  it("maps a district-only sale row to its region and subregion", () => {
    const district = DISTRICTS[0];
    const scope = scopeForDistrict(district.id);
    expect(scope).not.toBeNull();
    const rows = [tx("2025-01-01", "Alpha Court", district.id, 1, 1)];
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, regionId: scope!.regionId ?? "" }),
    ).toHaveLength(1);
    expect(
      filterTransactions(rows, {
        ...EMPTY_FILTERS,
        subregionId: scope!.subregionId ?? "",
      }),
    ).toHaveLength(1);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, regionId: "not-a-region" }),
    ).toHaveLength(0);
  });

  it("joins the estate summary for MTR, school net and building age", () => {
    const rows = [tx("2025-01-01", "Alpha Court", "A", 1, 1)];
    const lookup = new Map([["E-Alpha Court", estate({})]]);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, mtrLine: "Island Line" }, lookup),
    ).toHaveLength(1);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, mtrLine: "Tung Chung Line" }, lookup),
    ).toHaveLength(0);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, schoolNet: "Net 62" }, lookup),
    ).toHaveLength(1);
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, maxBuildingAge: "5" }, lookup),
    ).toHaveLength(0);
    // Without the estate row, an estate-level filter cannot be satisfied.
    expect(
      filterTransactions(rows, { ...EMPTY_FILTERS, mtrLine: "Island Line" }),
    ).toHaveLength(0);
  });

  it("counts filter groups", () => {
    expect(activeTransactionFilterCount(EMPTY_FILTERS)).toBe(0);
    expect(
      activeTransactionFilterCount({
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

describe("unit URL state", () => {
  it("round-trips filters and sort", () => {
    const search = transactionStateToSearch({
      filters: {
        ...EMPTY_FILTERS,
        query: "Alpha",
        districtId: "D1",
        from: "2025-01-01",
        bedrooms: "2",
        minPrice: "4000000",
        maxNetArea: "700",
      },
      sortKey: "price",
      direction: "asc",
    });
    const params = new URLSearchParams(search);
    expect(params.get("q")).toBe("Alpha");
    expect(params.get("usort")).toBe("price");
    expect(params.get("udir")).toBe("asc");
    expect(params.has("view")).toBe(false);

    const restored = transactionStateFromParams(search);
    expect(restored.filters.query).toBe("Alpha");
    expect(restored.filters.minPrice).toBe("4000000");
    expect(restored.filters.maxNetArea).toBe("700");
    expect(restored.sortKey).toBe("price");
    expect(restored.direction).toBe("asc");
  });

  it("serializes shared filters from state and keeps unrelated params", () => {
    const search = transactionStateToSearch(
      {
        filters: { ...EMPTY_FILTERS, mtrLine: "Island Line" },
        sortKey: "date",
        direction: "desc",
      },
      "?view=units&estate=E1&mtr=Tung%20Chung%20Line",
    );
    expect(search).toBe("?view=units&estate=E1&mtr=Island+Line");
  });
});

describe("specToTransactionFilters", () => {
  it("maps unit slots and the estate join into transaction filters", () => {
    const parse = parseQuery("2 bed under 6m 500至700尺 in Sha Tin");
    expect(parse.spec).not.toBeNull();
    const { state, notes } = specToTransactionFilters(parse.spec!);
    expect(state.filters.bedrooms).toBe("2");
    expect(state.filters.maxPrice).toBe("6000000");
    expect(state.filters.minNetArea).toBe("500");
    expect(state.filters.maxNetArea).toBe("700");
    expect(state.filters.subregionId).toBeTruthy();
    expect(notes).toHaveLength(0);
  });

  it("maps sorts and discloses the estate-only one", () => {
    const cheap = specToTransactionFilters(
      parseQuery("cheapest 2 bed in TKO").spec!,
    );
    expect(cheap.state.sortKey).toBe("price");
    // "Cheapest first" means ascending price.
    expect(cheap.state.direction).toBe("asc");

    const active = specToTransactionFilters(
      parseQuery("most active in TKO").spec!,
    );
    expect(active.state.sortKey).toBe("date");
    expect(active.notes.join(" ")).toContain("estate filter");

    const named = specToTransactionFilters(parseQuery("Sha Tin").spec!);
    expect(named.state.sortKey).toBe("date");
  });
});
