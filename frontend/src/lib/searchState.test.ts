import { describe, expect, it } from "vitest";
import { DISTRICTS, SUBREGIONS, scopeForDistrict } from "./geo";
import {
  DEFAULT_SEARCH_STATE,
  searchStateFromParams,
  searchStateToSearch,
} from "./searchState";

describe("searchStateFromParams", () => {
  it("reads query, sort, and estate filters", () => {
    const state = searchStateFromParams(
      "?q=park&sort=latest_price&district=D1" +
        "&mtr=Island%20Line&school=Net%2062&maxAge=5",
    );

    expect(state.query).toBe("park");
    expect(state.sort).toBe("latest_price");
    expect(state.filters.districtId).toBe("D1");
    expect(state.filters.mtrLine).toBe("Island Line");
    expect(state.filters.schoolNet).toBe("Net 62");
    expect(state.filters.maxBuildingAge).toBe("5");
  });

  it("ignores unit-only params", () => {
    const state = searchStateFromParams(
      "?minPrice=5000000&minNetArea=300&bedrooms=3&from=2025-01-01",
    );

    expect(state).toEqual(DEFAULT_SEARCH_STATE);
  });

  it("falls back to defaults for missing or invalid values", () => {
    const state = searchStateFromParams("?sort=unknown");

    expect(state).toEqual(DEFAULT_SEARCH_STATE);
  });

  it("reads a region and subregion scope", () => {
    const state = searchStateFromParams("?region=20&subregion=2010");

    expect(state.filters.regionId).toBe("20");
    expect(state.filters.subregionId).toBe("2010");
    expect(state.filters.districtId).toBe("");
  });

  it("back-fills parents for district-only links", () => {
    const district = DISTRICTS.find((item) =>
      item.aliases.includes("Happy Valley"),
    );
    expect(district).toBeDefined();

    const state = searchStateFromParams(`?district=${district!.id}`);
    expect(state.filters.districtId).toBe(district!.id);
    expect(state.filters.subregionId).toBe(district!.subregionId);
    expect(state.filters.regionId).not.toBe("");
  });

  it("derives the region when a subregion contradicts it", () => {
    const tko = SUBREGIONS.find((sub) => sub.en === "Tseung Kwan O");
    expect(tko).toBeDefined();

    const state = searchStateFromParams(`?region=99&subregion=${tko!.id}`);
    expect(state.filters.regionId).toBe(tko!.regionId);
    expect(state.filters.subregionId).toBe(tko!.id);
  });

  it("lets a district override contradictory region and subregion params", () => {
    const district = DISTRICTS.find((item) =>
      item.aliases.includes("Lohas Park"),
    );
    expect(district).toBeDefined();
    const expected = scopeForDistrict(district!.id);
    expect(expected).not.toBeNull();

    const state = searchStateFromParams(
      `?region=10&subregion=9999&district=${district!.id}`,
    );
    expect(state.filters.regionId).toBe(expected!.regionId);
    expect(state.filters.subregionId).toBe(expected!.subregionId);
  });
});

describe("searchStateToSearch", () => {
  it("serializes only non-default values and preserves other params", () => {
    const search = searchStateToSearch(
      {
        query: "park",
        sort: "latest_price",
        filters: {
          ...DEFAULT_SEARCH_STATE.filters,
          districtId: "D1",
          schoolNet: "Net 62",
          mtrLine: "Island Line",
        },
      },
      "?estate=E1",
    );

    const params = new URLSearchParams(search);
    expect(params.get("estate")).toBe("E1");
    expect(params.get("q")).toBe("park");
    expect(params.get("sort")).toBe("latest_price");
    expect(params.get("district")).toBe("D1");
    expect(params.get("school")).toBe("Net 62");
    expect(params.get("mtr")).toBe("Island Line");
  });

  it("serializes the location cascade at each level", () => {
    const search = searchStateToSearch({
      ...DEFAULT_SEARCH_STATE,
      filters: {
        ...DEFAULT_SEARCH_STATE.filters,
        regionId: "20",
        subregionId: "2010",
        districtId: "100205",
      },
    });

    const params = new URLSearchParams(search);
    expect(params.get("region")).toBe("20");
    expect(params.get("subregion")).toBe("2010");
    expect(params.get("district")).toBe("100205");
  });

  it("removes its own stale params and leaves unit filters for the Units view", () => {
    const search = searchStateToSearch(
      DEFAULT_SEARCH_STATE,
      "?estate=E1&minPrice=1&bedrooms=2&mtr=Island%20Line",
    );

    // The estate view owns q/sort/region/subregion/district/mtr/school/maxAge.
    // Unit params survive a tab switch so Units can restore them.
    expect(search).toBe("?estate=E1&minPrice=1&bedrooms=2");
  });
});
