import { describe, expect, it } from "vitest";
import {
  hintSpec,
  parseQuery,
  refineDirection,
  specHasUnitSlots,
  specToState,
  warmEstateIndex,
  type NlParse,
} from "./lexicon";
import { DISTRICTS, SUBREGIONS } from "./geo";
import { searchStateFromParams, searchStateToSearch } from "./searchState";

function applied(parse: NlParse) {
  expect(parse.kind).toBe("applied");
  if (!parse.spec) throw new Error("expected a spec");
  return parse.spec;
}

describe("rent is not a sale price", () => {
  it("discloses a rent budget instead of setting a sale ceiling", () => {
    const spec = applied(parseQuery("租金2萬以下 沙田"));
    expect(spec.filters.maxPrice).toBe("");
    expect(spec.filters.subregionId).toBe("3017");
    expect(spec.ignored).toContain("Rental (rent data is not filterable)");
    expect(spec.unrecognised).toEqual([]);
  });

  it("does the same in English", () => {
    for (const text of [
      "rent under 20k in Sha Tin",
      "lease under 20k in Sha Tin",
    ]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.maxPrice).toBe("");
      expect(spec.filters.subregionId).toBe("3017");
      expect(spec.ignored).toContain("Rental (rent data is not filterable)");
      expect(spec.unrecognised).toEqual([]);
    }
  });

  it("covers the other ways people write rent", () => {
    for (const text of [
      "出租2萬以下 沙田",
      "租2萬以下 沙田",
      "租價2萬以下 沙田",
      "租金每月2萬以下 沙田",
      "每月租金2萬以下 沙田",
      "每年租金2萬以下 沙田",
      "我想租金2萬以下 沙田",
      "房租2萬以下 沙田",
    ]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.maxPrice).toBe("");
      expect(spec.filters.subregionId).toBe("3017");
      expect(spec.ignored).toContain("Rental (rent data is not filterable)");
    }
  });

  it("still reads an ordinary sale price", () => {
    const spec = applied(parseQuery("600萬以下 沙田"));
    expect(spec.filters.maxPrice).toBe("6000000");
    expect(spec.ignored).toEqual([]);
  });

  it("discloses the leftover prefix", () => {
    for (const [text, leftover] of [
      ["每月租金2萬以下 沙田", "每月"],
      ["我想租金2萬以下 沙田", "我想"],
    ]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.maxPrice).toBe("");
      expect(spec.unrecognised).toContain(leftover);
      expect(spec.ignored).toContain("Rental (rent data is not filterable)");
    }
  });

  it("does not turn a rent-per-ft rate into a per-ft filter", () => {
    for (const text of [
      "租金每呎約2萬以下 沙田",
      "出租每呎大約2萬以下 沙田",
      "每月租金每呎約 2萬以下 沙田",
      "租金約每呎2萬以下 沙田",
      "出租大概每呎2萬以下 沙田",
      "租金每尺約2萬以下 沙田",
      "租金約每平方尺2萬以下 沙田",
      "租金每尺2萬以下沙田",
    ]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.minNetFtPrice).toBe("");
      expect(spec.filters.maxNetFtPrice).toBe("");
      expect(spec.filters.maxPrice).toBe("");
      expect(spec.ignored).toContain("Rental (rent data is not filterable)");
    }
  });

  it("reads 租約 with a sub-million amount as a tenancy budget", () => {
    for (const text of [
      "租約2萬以下 沙田",
      "租約 15000 沙田",
      "租約2萬至3萬 沙田",
      "租約2萬到3萬 沙田",
    ]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.minPrice).toBe("");
      expect(spec.filters.maxPrice).toBe("");
      expect(spec.ignored).toContain("Rental (rent data is not filterable)");
    }
  });

  it("leaves 租約 without an amount as unrecognised", () => {
    const spec = applied(parseQuery("租約 沙田"));
    expect(spec.filters.minPrice).toBe("");
    expect(spec.filters.maxPrice).toBe("");
    expect(spec.filters.subregionId).toBe("3017");
    expect(spec.unrecognised).toContain("租約");
    expect(spec.ignored).toEqual([]);
  });

  it("does not mistake a lease word for a budget", () => {
    for (const text of ["租約 600萬以下 沙田", "租金回報 600萬以下 沙田"]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.maxPrice).toBe("6000000");
      expect(spec.ignored).toEqual([]);
    }
  });
});

describe("per-ft² price", () => {
  it("reads an English rate before the absolute-price rule", () => {
    const spec = applied(parseQuery("under 15k per sq ft in 沙田"));
    expect(spec.filters.maxNetFtPrice).toBe("15000");
    expect(spec.filters.maxPrice).toBe("");
    expect(spec.filters.subregionId).toBe("3017");
    expect(spec.applied).toContainEqual({
      field: "Price/ft²",
      value: "≤ HK$15k/ft²",
    });
  });

  it("reads the Chinese rate forms", () => {
    for (const [text, expected] of [
      ["每呎一萬五以下 沙田", "15000"],
      ["每平方呎一萬五以下 沙田", "15000"],
      ["呎價一萬五以下 沙田", "15000"],
      ["每呎15000以下 沙田", "15000"],
      ["每呎2萬以下 沙田", "20000"],
      ["每呎1.5萬以下 沙田", "15000"],
      ["每呎一萬五千以下 沙田", "15000"],
      ["每呎一萬零五以下 沙田", "10005"],
      ["每呎萬五以下 沙田", "15000"],
      ["每呎十五萬以下 沙田", "150000"],
      ["每呎約2萬以下 沙田", "20000"],
      ["每呎大約2萬以下 沙田", "20000"],
      ["每呎約 2萬以下 沙田", "20000"],
      ["每尺一萬五以下 沙田", "15000"],
      ["每平方尺一萬五以下 沙田", "15000"],
      ["尺價一萬五以下 沙田", "15000"],
      ["每尺2萬以下 沙田", "20000"],
    ] as const) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.maxNetFtPrice).toBe(expected);
      expect(spec.filters.maxPrice).toBe("");
      expect(spec.filters.minPrice).toBe("");
      expect(spec.filters.subregionId).toBe("3017");
    }
  });

  it("reads a rate range and a floor", () => {
    const range = applied(parseQuery("每呎一萬五至二萬 沙田"));
    expect(range.filters.minNetFtPrice).toBe("15000");
    expect(range.filters.maxNetFtPrice).toBe("20000");
    expect(range.filters.maxPrice).toBe("");

    const chineseFloor = applied(parseQuery("每呎2萬以上 沙田"));
    expect(chineseFloor.filters.minNetFtPrice).toBe("20000");
    expect(chineseFloor.filters.maxNetFtPrice).toBe("");
    expect(chineseFloor.filters.minPrice).toBe("");

    for (const text of [
      "10k to 15k per sq ft in 沙田",
      "10k-15k per sq ft in 沙田",
      "10k 15k per sq ft in 沙田",
      "10 to 15k psf in 沙田",
      "10000 to 15000 psf in 沙田",
    ]) {
      const english = applied(parseQuery(text));
      expect(english.filters.minNetFtPrice).toBe("10000");
      expect(english.filters.maxNetFtPrice).toBe("15000");
      expect(english.filters.maxPrice).toBe("");
    }

    for (const [text, minimum, maximum] of [
      ["10000 to 15k psf in 沙田", "10000", "15000"],
      ["15000-20k psf in 沙田", "15000", "20000"],
      ["一萬五 to 二萬 per sq ft", "15000", "20000"],
    ] as const) {
      const english = applied(parseQuery(text));
      expect(english.filters.minNetFtPrice).toBe(minimum);
      expect(english.filters.maxNetFtPrice).toBe(maximum);
      expect(english.filters.maxPrice).toBe("");
    }

    const chineseChiRange = applied(parseQuery("每尺一萬五至二萬 沙田"));
    expect(chineseChiRange.filters.minNetFtPrice).toBe("15000");
    expect(chineseChiRange.filters.maxNetFtPrice).toBe("20000");

    const chineseChiFloor = applied(parseQuery("尺價一萬五以上 沙田"));
    expect(chineseChiFloor.filters.minNetFtPrice).toBe("15000");

    const floor = applied(parseQuery("over 10k per sq ft in 沙田"));
    expect(floor.filters.minNetFtPrice).toBe("10000");
    expect(floor.filters.maxNetFtPrice).toBe("");
  });

  it("reads psf and a dollar amount", () => {
    for (const text of [
      "below $15,000 psf in 沙田",
      "below $１５，０００ psf in 沙田",
      "10000-15000 psf in 沙田",
    ]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.minNetFtPrice).toBe(
        text.startsWith("10000") ? "10000" : "",
      );
      expect(spec.filters.maxNetFtPrice).toBe("15000");
      expect(spec.filters.maxPrice).toBe("");
    }
  });

  it("discloses a per-square-metre rate instead of reading a sale price", () => {
    for (const text of [
      "每平方米15萬以下 沙田",
      "per sq m 15000 in 沙田",
      "under 15k per sq m in 沙田",
    ]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.maxPrice).toBe("");
      expect(spec.filters.minPrice).toBe("");
      expect(spec.filters.maxNetFtPrice).toBe("");
      expect(spec.filters.minNetFtPrice).toBe("");
      expect(spec.ignored).toContain(
        "Per-square-metre price (the filter is HK$/ft²)",
      );
    }
  });

  it("keeps a separate sale budget when the rate itself is unreadable", () => {
    const spec = applied(parseQuery("每呎幾錢 600萬以下 沙田"));
    expect(spec.filters.maxPrice).toBe("6000000");
    expect(spec.filters.maxNetFtPrice).toBe("");
    expect(spec.filters.minNetFtPrice).toBe("");
    expect(spec.ignored).toContain("Per-ft² price (could not read an amount)");
  });

  it("applies a per-ft² rate and a sale budget typed together", () => {
    const spec = applied(parseQuery("每呎約2萬以下 600萬以下 沙田"));
    expect(spec.filters.maxNetFtPrice).toBe("20000");
    expect(spec.filters.maxPrice).toBe("6000000");
  });

  it("discloses a rate with no direction", () => {
    for (const text of ["15k per sq ft", "每呎一萬五"]) {
      const parse = parseQuery(text);
      expect(parse.kind).toBe("unresolved");
      expect(parse.spec?.filters.maxNetFtPrice).toBe("");
      expect(parse.spec?.filters.minNetFtPrice).toBe("");
      expect(
        parse.spec?.ignored.some((line) => line.startsWith("Per-ft² price")),
      ).toBe(true);
    }
  });

  it("never applies a rate when the sentence is about rent", () => {
    const spec = applied(parseQuery("租金每呎一萬五以下 沙田"));
    expect(spec.filters.maxNetFtPrice).toBe("");
    expect(spec.filters.maxPrice).toBe("");
    expect(spec.ignored).toContain("Rental (rent data is not filterable)");
  });
});

describe("港島 shorthand", () => {
  it("resolves to Hong Kong Island in a sentence", () => {
    const spec = applied(parseQuery("港島 兩房"));
    expect(spec.filters.regionId).toBe("10");
    expect(spec.filters.bedrooms).toBe("2");
    expect(spec.unrecognised).toEqual([]);
  });

  it("does not swallow the district or the line", () => {
    expect(applied(parseQuery("港島西 兩房")).filters.districtId).toBe(
      "100102",
    );
    expect(applied(parseQuery("港島綫 兩房")).filters.mtrLine).toBe(
      "Island Line",
    );
  });
});

describe("district coverage", () => {
  it("parses at least one label for every district", () => {
    const regionOf = new Map(
      SUBREGIONS.map((subregion) => [subregion.id, subregion.regionId]),
    );
    const misses = DISTRICTS.filter((district) => {
      const labels = [
        district.en,
        district.zh,
        ...(district.aliases ?? []),
      ].filter((label): label is string => Boolean(label));
      return !labels.some((label) => {
        const parse = parseQuery(label);
        const filters = parse.spec?.filters;
        if (parse.kind === "applied" && filters) {
          return (
            filters.districtId === district.id ||
            filters.subregionId === district.subregionId ||
            filters.regionId === regionOf.get(district.subregionId)
          );
        }
        if (parse.kind === "ambiguous" && parse.spec) {
          return parse.spec.hints.some(
            (hint) =>
              hint.kind === "place" &&
              (hint.scope.districtId === district.id ||
                hint.scope.subregionId === district.subregionId ||
                hint.scope.regionId === regionOf.get(district.subregionId)),
          );
        }
        return false;
      });
    }).map((district) => district.id);
    expect(misses).toEqual([]);
  });
});

describe("neighbourhood and station coverage", () => {
  it("resolves a neighbourhood inside an existing district", () => {
    for (const text of ["葵芳 兩房", "荔景 兩房"]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.districtId).toBe("301201");
      expect(spec.filters.bedrooms).toBe("2");
    }
  });

  it("asks about 半山 instead of guessing", () => {
    const parse = parseQuery("半山 兩房");
    expect(parse.kind).toBe("ambiguous");
    expect(parse.spec?.hints.map((hint) => hint.label)).toContain(
      "Mid-Levels West",
    );
  });

  it("reaches the North district by its unambiguous labels", () => {
    for (const text of ["North District", "新界北"]) {
      expect(applied(parseQuery(text)).filters.districtId).toBe("301502");
    }
  });

  it("recognises a station name as its district", () => {
    expect(applied(parseQuery("奧運站")).filters.districtId).toBe("200505");
  });

  it("discloses near-station proximity instead of guessing a line", () => {
    for (const text of ["大角咀近奧運站 兩房", "大角咀 近 奧運站 兩房"]) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.districtId).toBe("200506");
      expect(spec.filters.bedrooms).toBe("2");
      expect(spec.ignored.some((line) => line.startsWith("Near 奧運站"))).toBe(
        true,
      );
      expect(spec.unrecognised).toEqual([]);
    }
  });

  it("discloses a station before it can become a place", () => {
    for (const text of ["near Olympic station", "近香港站"]) {
      const parse = parseQuery(text);
      expect(parse.kind).toBe("unresolved");
      expect(parse.spec?.filters.districtId).toBe("");
      expect(parse.spec?.ignored.some((line) => line.startsWith("Near "))).toBe(
        true,
      );
    }
  });

  it("does not leak 站 from the generic near-MTR phrasing", () => {
    const spec = applied(parseQuery("近地鐵站 沙田"));
    expect(spec.ignored).toContain("MTR proximity (line-level data only)");
    expect(spec.unrecognised).toEqual([]);
  });

  it("uses the resolved label for an English second place", () => {
    const spec = applied(parseQuery("Sha Tin Tai Po 兩房"));
    expect(spec.ignored).toContain(
      "Additional places Tai Po (one place per search)",
    );
  });

  it("keeps a line plus station sentence as a line and a place", () => {
    const spec = applied(parseQuery("near Tsuen Wan Line in Kowloon Station"));
    expect(spec.filters.mtrLine).toBe("Tsuen Wan Line");
    expect(spec.filters.districtId).toBe("200504");
    expect(spec.ignored).toEqual([]);
    expect(spec.unrecognised).toEqual([]);
  });

  it("consumes a second place and says one place per search", () => {
    const spec = applied(parseQuery("沙田 大埔 兩房"));
    expect(spec.filters.subregionId).toBe("3017");
    expect(spec.ignored).toContain(
      "Additional places 大埔 (one place per search)",
    );
    expect(spec.unrecognised).toEqual([]);
  });
});

describe("one utterance, one spec", () => {
  it("reads bedrooms and a place from a natural sentence", () => {
    const spec = applied(parseQuery("2 bedroom flat in TKO"));
    expect(spec.filters.bedrooms).toBe("2");
    expect(spec.filters.regionId).toBe("20");
    expect(spec.filters.subregionId).toBe("2010");
    expect(spec.filters.districtId).toBe("");
    expect(spec.unrecognised).toEqual([]);
    expect(spec.applied.map((slot) => slot.field)).toEqual([
      "Bedrooms",
      "Location",
    ]);
  });

  it("combines bedrooms, a price ceiling and a district", () => {
    const spec = applied(parseQuery("3 bed under 6m in Sha Tin"));
    expect(spec.filters.bedrooms).toBe("3");
    expect(spec.filters.maxPrice).toBe("6000000");
    expect(spec.filters.subregionId).toBe("3017");
    expect(spec.applied).toContainEqual({ field: "Price", value: "≤ HK$6M" });
  });

  it("reads a square-foot range", () => {
    const spec = applied(parseQuery("500-700 sq ft in Tuen Mun"));
    expect(spec.filters.minNetArea).toBe("500");
    expect(spec.filters.maxNetArea).toBe("700");
    expect(spec.filters.subregionId).toBe("3013");
  });

  it("accepts 尺 as 呎", () => {
    for (const [text, minimum, maximum] of [
      ["500尺 沙田", "500", "599"],
      ["500平方尺 沙田", "500", "599"],
      ["500尺兩房", "500", "599"],
      ["500至700尺 沙田", "500", "700"],
      ["500尺以下 沙田", "", "500"],
      ["500尺以上 沙田", "500", ""],
    ] as const) {
      const spec = applied(parseQuery(text));
      expect(spec.filters.minNetArea).toBe(minimum);
      expect(spec.filters.maxNetArea).toBe(maximum);
      expect(spec.unrecognised).toEqual([]);
    }
  });

  it("marks a vague size word as a default", () => {
    const spec = applied(parseQuery("middle size in Kowloon City"));
    expect(spec.filters.minNetArea).toBe("400");
    expect(spec.filters.maxNetArea).toBe("700");
    expect(spec.filters.subregionId).toBe("2009");
    expect(spec.applied[0]).toEqual({
      field: "Area",
      value: "400–700 ft²",
      defaulted: true,
    });
  });

  it("consumes the word size after any vague word", () => {
    for (const text of ["small size", "large size", "middle size"]) {
      const spec = applied(parseQuery(text));
      expect(spec.unrecognised).toEqual([]);
      expect(spec.applied[0].defaulted).toBe(true);
    }
  });

  it("handles the documented acceptance sentence", () => {
    const spec = applied(parseQuery("2 bed middle size in sha tin"));
    expect(spec.filters.bedrooms).toBe("2");
    expect(spec.filters.subregionId).toBe("3017");
    expect([spec.filters.minNetArea, spec.filters.maxNetArea]).toEqual([
      "400",
      "700",
    ]);
    expect(spec.hints).toHaveLength(3);
    // Every band hint keeps the rest of the sentence, including the scope.
    for (const hint of spec.hints) {
      const next = hintSpec(spec, hint);
      expect(next.filters.bedrooms).toBe("2");
      expect(next.filters.subregionId).toBe("3017");
    }
  });

  it("accepts the size spellings people use", () => {
    for (const text of ["medium sized flat", "mid sized flat"]) {
      const spec = applied(parseQuery(text));
      expect([spec.filters.minNetArea, spec.filters.maxNetArea]).toEqual([
        "400",
        "700",
      ]);
    }
  });

  it("offers neighbouring bands while a default is applied", () => {
    const middle = applied(parseQuery("2 bed middle size"));
    expect(middle.hints.map((hint) => hint.label)).toEqual([
      "300–500 ft²",
      "500–700 ft²",
      "700–900 ft²",
    ]);
    expect(middle.hints.every((hint) => hint.level === "size")).toBe(true);

    // Choosing a band keeps the rest of the sentence.
    const picked = middle.hints[0];
    const next = hintSpec(middle, picked);
    expect(next.filters.bedrooms).toBe("2");
    expect(next.filters.minNetArea).toBe("300");
    expect(next.filters.maxNetArea).toBe("500");
    expect(next.applied).toContainEqual({
      field: "Area",
      value: "300–500 ft²",
    });
    // The chosen band is not a default, and the band hints are spent.
    expect(next.applied.every((slot) => !slot.defaulted)).toBe(true);
    expect(next.hints).toEqual([]);

    const small = applied(parseQuery("small flat"));
    expect(small.hints.map((hint) => hint.label)).toEqual([
      "≤ 300 ft²",
      "300–450 ft²",
    ]);

    const large = applied(parseQuery("large flat"));
    expect(large.hints.map((hint) => hint.label)).toEqual([
      "700–900 ft²",
      "900–1200 ft²",
    ]);
  });

  it("does not read a place as a size word", () => {
    // "mid levels central" is a district; only "mid size" is a band.
    const place = applied(parseQuery("flat in mid levels central"));
    expect(place.filters.minNetArea).toBe("");
    expect(place.filters.maxNetArea).toBe("");
    expect(place.filters.districtId).toBe("100101");

    const band = applied(parseQuery("mid size"));
    expect([band.filters.minNetArea, band.filters.maxNetArea]).toEqual([
      "400",
      "700",
    ]);
  });

  it("reads Chinese size words only next to 單位", () => {
    const big = applied(parseQuery("大單位"));
    expect([big.filters.minNetArea, big.filters.maxNetArea]).toEqual([
      "700",
      "",
    ]);

    const small = applied(parseQuery("細單位"));
    expect([small.filters.minNetArea, small.filters.maxNetArea]).toEqual([
      "",
      "400",
    ]);

    const middle = applied(parseQuery("中型單位"));
    expect([middle.filters.minNetArea, middle.filters.maxNetArea]).toEqual([
      "400",
      "700",
    ]);

    // 大埔 is a place, not a size.
    const taiPo = applied(parseQuery("大埔"));
    expect(taiPo.filters.minNetArea).toBe("");
    expect(taiPo.filters.maxNetArea).toBe("");
    expect(taiPo.filters.districtId || taiPo.filters.subregionId).not.toBe("");
  });

  it("maps ordering words onto the existing sort keys", () => {
    const spec = applied(parseQuery("cheapest 2 bed in Kwun Tong"));
    expect(spec.sort).toBe("latest_price");
    expect(spec.filters.bedrooms).toBe("2");
    expect(spec.filters.subregionId).toBe("2007");
    expect(spec.applied.map((slot) => slot.field)).toContain("Sort");
  });

  it("reads a room count the way people say it", () => {
    const spec = applied(parseQuery("3 room flat in Tsuen Wan"));
    expect(spec.filters.bedrooms).toBe("3");
    expect(spec.filters.subregionId).toBe("3011");
  });

  it("maps a vague size word to a marked band", () => {
    const spec = applied(parseQuery("big flat in Kowloon"));
    expect(spec.filters.minNetArea).toBe("700");
    expect(spec.filters.regionId).toBe("20");
    expect(spec.applied.some((slot) => slot.defaulted)).toBe(true);
  });

  it("reads a decimal price", () => {
    const spec = applied(parseQuery("under 6.5m in TKO"));
    expect(spec.filters.maxPrice).toBe("6500000");
    expect(spec.filters.subregionId).toBe("2010");
  });

  it("does not mistake a place for an MTR line", () => {
    // "Tung Chung" is a district; only "Tung Chung Line" is the railway.
    const spec = applied(parseQuery("flat in Tung Chung"));
    expect(spec.filters.mtrLine).toBe("");
    expect(spec.filters.districtId).toBe("301803");
  });

  it("reads an MTR line", () => {
    const spec = applied(parseQuery("near the island line"));
    expect(spec.filters.mtrLine).toBe("Island Line");
  });

  it("reads a numeric school net", () => {
    const spec = applied(parseQuery("school net 41"));
    expect(spec.filters.schoolNet).toBe("Kowloon City");
    // The filter matches the net name, so say that it is not id 41 alone.
    expect(
      spec.applied.find((slot) => slot.field === "School net")?.value,
    ).toContain("all nets with this name");
  });

  it("shows a decimal back as the user typed it", () => {
    const parse = parseQuery("2 bed 6.5m");
    expect(parse.spec?.unrecognised).toEqual(["6.5m"]);
  });

  it("resolves a typo in the leftover phrase", () => {
    const spec = applied(parseQuery("shaitn"));
    expect(spec.filters.subregionId).toBe("3017");
  });
});

describe("no silent guessing", () => {
  it("asks which place for an ambiguous abbreviation", () => {
    const parse = parseQuery("KT");
    expect(parse.kind).toBe("ambiguous");
    expect(parse.question).toBe("Which place did you mean?");
    const spec = parse.spec;
    expect(spec?.filters.subregionId).toBe("");
    expect(spec?.filters.districtId).toBe("");
    expect(
      spec?.hints
        .map((hint) =>
          hint.kind === "place"
            ? hint.scope.districtId || hint.scope.subregionId
            : "",
        )
        .sort(),
    ).toEqual(["2007", "200903"]);
  });

  it("keeps the non-location slots when the place is ambiguous", () => {
    const parse = parseQuery("2 bed in KT");
    expect(parse.kind).toBe("ambiguous");
    expect(parse.spec?.filters.bedrooms).toBe("2");
    expect(parse.spec?.filters.subregionId).toBe("");
    expect(parse.spec?.hints).toHaveLength(2);
  });

  it("asks which region for a bare direction", () => {
    const parse = parseQuery("east");
    expect(parse.kind).toBe("ambiguous");
    expect(parse.question).toBe("East of which region?");
    expect(
      parse.spec?.hints
        .map((hint) => (hint.kind === "place" ? hint.scope.regionId : ""))
        .sort(),
    ).toEqual(["10", "20", "30"]);
  });

  it("anchors a direction to the visible cascade", () => {
    const spec = applied(parseQuery("east", { regionId: "10" }));
    expect(spec.filters.subregionId).toBe("1004");
  });

  it("names the direction and the level it is asking about", () => {
    expect(parseQuery("east").question).toBe("East of which region?");
    const anchored = parseQuery("east", { regionId: "20" });
    expect(anchored.kind).toBe("ambiguous");
    expect(anchored.question).toBe("East of which subregion?");
    expect(anchored.spec?.hints.map((hint) => hint.level)).toEqual([
      "subregion",
      "subregion",
      "subregion",
    ]);
    expect(
      anchored.spec?.hints
        .map((hint) => (hint.kind === "place" ? hint.scope.subregionId : ""))
        .sort(),
    ).toEqual(["2007", "2010", "2011"]);
  });

  it("refines a direction hint into real subregions", () => {
    // Clicking a region hint must not apply the whole region: re-parsing with
    // that anchor turns "east" into East Kowloon.
    const first = parseQuery("2 bed in east");
    expect(first.kind).toBe("ambiguous");
    expect(first.question).toBe("East of which region?");
    const refined = refineDirection(first, "20");
    expect(refined.kind).toBe("ambiguous");
    expect(refined.spec?.filters.bedrooms).toBe("2");
    expect(
      refined.spec?.hints
        .map((hint) => (hint.kind === "place" ? hint.scope.subregionId : ""))
        .sort(),
    ).toEqual(["2007", "2010", "2011"]);
  });

  it("refuses a place outside Hong Kong", () => {
    const parse = parseQuery("3 bed in Shenzhen");
    expect(parse.kind).toBe("refused");
    expect(parse.term).toBe("shenzhen");
    expect(parse.spec).toBeNull();
  });

  it("reports nonsense instead of matching something", () => {
    const parse = parseQuery("qwepoiqwepoi");
    expect(parse.kind).toBe("unresolved");
    expect(parse.spec).toBeNull();
  });

  it("still applies the parts it understood when one word is unknown", () => {
    const spec = applied(parseQuery("2 bed zzzz in TKO"));
    expect(spec.filters.bedrooms).toBe("2");
    expect(spec.filters.subregionId).toBe("2010");
    expect(spec.unrecognised).toEqual(["zzzz"]);
  });
});

describe("disclosure", () => {
  it("names concepts it cannot filter", () => {
    const spec = applied(parseQuery("sea view in TKO"));
    expect(spec.filters.subregionId).toBe("2010");
    expect(spec.ignored).toContain("View (no view data)");
  });

  it("says MTR filters are line-level only", () => {
    const spec = applied(parseQuery("2 bed in tko near mtr station"));
    expect(spec.ignored).toContain("MTR proximity (line-level data only)");
    expect(spec.filters.mtrLine).toBe("");
    expect(spec.filters.subregionId).toBe("2010");
  });

  it("reads a bare size as its decade band", () => {
    const spec = applied(parseQuery("2 bed 500 sq ft in TKO"));
    expect(spec.filters.minNetArea).toBe("500");
    expect(spec.filters.maxNetArea).toBe("599");
    expect(spec.ignored).toEqual([]);
  });

  it("still reports ignored concepts when nothing else applies", () => {
    const view = parseQuery("sea view");
    expect(view.kind).toBe("unresolved");
    expect(view.spec?.ignored).toContain("View (no view data)");

    const mtr = parseQuery("mtr");
    expect(mtr.kind).toBe("unresolved");
    expect(mtr.spec?.ignored).toContain("MTR proximity (line-level data only)");
  });

  it("reports a school net that is not in the snapshot", () => {
    const parse = parseQuery("school net 19");
    expect(parse.kind).toBe("unresolved");
    expect(parse.spec?.ignored.join(" ")).toContain("not in this snapshot");
  });
});

describe("hint composition", () => {
  it("keeps a chosen band when the place is answered afterwards", () => {
    const parse = parseQuery("middle size in KT");
    expect(parse.kind).toBe("ambiguous");
    if (!parse.spec) throw new Error("expected a spec");

    const band = parse.spec.hints.find((hint) => hint.kind === "size");
    expect(band).toBeDefined();
    if (!band) return;
    const withBand = hintSpec(parse.spec, band);
    expect(withBand.filters.minNetArea).toBe("300");
    // Choosing a band does not answer the place question.
    expect(withBand.hints.some((hint) => hint.kind === "place")).toBe(true);

    const place = withBand.hints.find((hint) => hint.kind === "place");
    expect(place).toBeDefined();
    if (!place) return;
    const answered = hintSpec(withBand, place);
    expect(answered.filters.minNetArea).toBe("300");
    expect(answered.filters.maxNetArea).toBe("500");
    expect(
      answered.filters.subregionId || answered.filters.districtId,
    ).not.toBe("");
    expect(answered.hints).toEqual([]);
  });

  it("keeps a chosen band through direction refinement", () => {
    const parse = parseQuery("middle size in east");
    expect(parse.kind).toBe("ambiguous");
    if (!parse.spec) throw new Error("expected a spec");
    const band = parse.spec.hints.find((hint) => hint.kind === "size");
    if (!band) throw new Error("expected a band hint");
    const withBand = hintSpec(parse.spec, band);
    const refined = refineDirection({ ...parse, spec: withBand }, "20");
    expect(refined.kind).toBe("ambiguous");
    expect(refined.spec?.filters.minNetArea).toBe("300");
    expect(refined.spec?.filters.maxNetArea).toBe("500");
    // The refined sentence still asks its question: exactly the three subregion
    // hints survive, so an empty hint list is not mistaken for "all place hints".
    expect(refined.spec?.hints).toHaveLength(3);
    expect(refined.spec?.hints.every((hint) => hint.kind === "place")).toBe(
      true,
    );
  });

  it("keeps a chosen place when the band is chosen afterwards", () => {
    const parse = parseQuery("middle size in KT");
    expect(parse.kind).toBe("ambiguous");
    if (!parse.spec) throw new Error("expected a spec");

    const place = parse.spec.hints.find(
      (hint) => hint.kind === "place" && hint.level === "subregion",
    );
    if (!place) throw new Error("expected a subregion hint");
    const answered = hintSpec(parse.spec, place);
    expect(answered.filters.subregionId).toBe("2007");
    expect(answered.filters.districtId).toBe("");

    // The band hints survive answering the place question.
    const bands = answered.hints.filter((hint) => hint.kind === "size");
    expect(bands).toHaveLength(3);
    const withBand = hintSpec(answered, bands[0]);
    expect(withBand.filters.subregionId).toBe("2007");
    expect(withBand.filters.minNetArea).toBe("300");
    expect(withBand.filters.maxNetArea).toBe("500");
    const area = withBand.applied.find((slot) => slot.field === "Area");
    expect(area).toEqual({ field: "Area", value: "300–500 ft²" });
    expect(withBand.hints).toEqual([]);
  });

  it("keeps a refined direction when the band is chosen afterwards", () => {
    const parse = parseQuery("middle size in east");
    const refined = refineDirection(parse, "20");
    expect(refined.spec?.hints.some((hint) => hint.kind === "place")).toBe(
      true,
    );
    const band = refined.spec?.hints.find((hint) => hint.kind === "size");
    if (!refined.spec || !band) {
      throw new Error("refineDirection dropped the band hints");
    }
    const withBand = hintSpec(refined.spec, band);
    expect(withBand.filters.minNetArea).toBe("300");
    expect(withBand.filters.maxNetArea).toBe("500");
    // The place question is still open, now at subregion level.
    expect(withBand.hints.some((hint) => hint.kind === "place")).toBe(true);
    expect(
      withBand.hints
        .filter((hint) => hint.kind === "place")
        .map((hint) => (hint.kind === "place" ? hint.level : "")),
    ).toEqual(["subregion", "subregion", "subregion"]);
  });

  it("does not refine a parse that was not a direction", () => {
    const parse = parseQuery("TKO");
    expect(refineDirection(parse, "10")).toBe(parse);
  });
});

describe("apply", () => {
  it("replaces the previous query rather than narrowing it", () => {
    const spec = applied(parseQuery("TKO"));
    const state = specToState(spec);
    expect(state.query).toBe("");
    expect(state.filters.mtrLine).toBe("");
    expect(state.filters.subregionId).toBe("2010");
    expect(state.sort).toBe("tx_count_12m");
  });

  it("turns a hint into a shareable URL", () => {
    const parse = parseQuery("KT");
    const districtHint = parse.spec?.hints.find(
      (hint) => hint.kind === "place" && hint.scope.districtId === "200903",
    );
    expect(districtHint).toBeDefined();
    if (!parse.spec || !districtHint) return;
    const url = searchStateToSearch(
      specToState(hintSpec(parse.spec, districtHint)),
    );
    expect(url).toContain("district=200903");
    expect(url).toContain("subregion=2009");
    expect(url).toContain("region=20");
  });
});

const ESTATES = [
  { estate_name_en: "Taikoo Shing", estate_name_zh: "太古城" },
  { estate_name_en: "Mei Foo Sun Chuen", estate_name_zh: "美孚新邨" },
  { estate_name_en: "Amoy Gardens", estate_name_zh: "淘大花園" },
];

describe("estate names", () => {
  it("combines an estate with other slots", () => {
    const spec = applied(
      parseQuery("太古城 兩房 under 6m", { estates: ESTATES }),
    );
    expect(spec.estate?.name).toBe("太古城");
    expect(spec.filters.bedrooms).toBe("2");
    expect(spec.filters.maxPrice).toBe("6000000");
    expect(spec.unrecognised).toEqual([]);
    expect(spec.applied.map((slot) => slot.field)).toEqual([
      "Bedrooms",
      "Price",
      "Estate",
    ]);
  });

  it("matches the English name and removes the whole span", () => {
    const spec = applied(
      parseQuery("mei foo sun chuen 3 bed", { estates: ESTATES }),
    );
    expect(spec.estate?.name).toBe("Mei Foo Sun Chuen");
    expect(spec.filters.bedrooms).toBe("3");
    expect(spec.unrecognised).toEqual([]);
  });

  it("prefers the estate to the district prefix", () => {
    // "Mei Foo Sun Chuen" starts with the district name "Mei Foo"; the estate
    // must win, and the rest must not leak into the district.
    const spec = applied(parseQuery("Mei Foo Sun Chuen", { estates: ESTATES }));
    expect(spec.estate?.name).toBe("Mei Foo Sun Chuen");
    expect(spec.filters.districtId).toBe("");
  });

  it("applies the estate as the text query, keeping the filters", () => {
    const spec = applied(parseQuery("太古城 兩房", { estates: ESTATES }));
    const state = specToState(spec);
    expect(state.query).toBe("太古城");
    // Bedrooms stay on the spec for the Units adapter; estate state is static.
    expect(spec.filters.bedrooms).toBe("2");
  });

  it("says how many estates share a name", () => {
    const shared = [
      ...ESTATES,
      { estate_name_en: "Amoy Gardens", estate_name_zh: "淘大花園" },
    ];
    const spec = applied(parseQuery("Amoy Gardens", { estates: shared }));
    expect(spec.estate?.count).toBe(2);
    expect(spec.applied.find((slot) => slot.field === "Estate")?.value).toBe(
      "Amoy Gardens (2 estates)",
    );
  });

  it("survives a direction hint being applied", () => {
    // Re-parsing for an anchored direction must see the same estate list, or the
    // estate disappears and "Mei Foo" leaks as a district.
    const parse = parseQuery("Mei Foo Sun Chuen east", { estates: ESTATES });
    expect(parse.spec?.estate?.name).toBe("Mei Foo Sun Chuen");
    const refined = refineDirection(parse, "20", { estates: ESTATES });
    expect(refined.spec?.estate?.name).toBe("Mei Foo Sun Chuen");
    expect(refined.spec?.filters.districtId).toBe("");
    expect(refined.kind).toBe("ambiguous");
  });

  it("wins over a district that shares its name", () => {
    const lohas = [
      { estate_name_en: "Lohas Park", estate_name_zh: "日出康城" },
    ];
    const spec = applied(parseQuery("Lohas Park", { estates: lohas }));
    expect(spec.estate?.name).toBe("Lohas Park");
    expect(spec.filters.districtId).toBe("");
  });

  it("round-trips the estate through the URL", () => {
    const spec = applied(parseQuery("太古城 兩房", { estates: ESTATES }));
    const state = specToState(spec);
    const restored = searchStateFromParams(searchStateToSearch(state));
    expect(restored.query).toBe("太古城");
  });

  it("rebuilds the index when the array identity changes", () => {
    const before = [...ESTATES];
    expect(
      applied(parseQuery("Amoy Gardens", { estates: before })).estate?.name,
    ).toBe("Amoy Gardens");

    // A new array (as a fresh fetch would provide) is re-indexed, so a name
    // added later is recognised.
    const after = [
      ...ESTATES,
      { estate_name_en: "Bel Air", estate_name_zh: "貝沙灣" },
    ];
    expect(
      applied(parseQuery("Bel Air", { estates: after })).estate?.name,
    ).toBe("Bel Air");
  });

  it("warms the index without changing behaviour", () => {
    const estates = [...ESTATES];
    expect(() => warmEstateIndex(estates)).not.toThrow();
    // A smoke test only: parseQuery would build the index itself, so this cannot
    // prove the cache was used, just that warming leaves behaviour intact.
    expect(applied(parseQuery("Taikoo Shing", { estates })).estate?.name).toBe(
      "Taikoo Shing",
    );
    expect(() => warmEstateIndex([])).not.toThrow();
  });

  it("does not recognise an estate name without the loaded list", () => {
    expect(parseQuery("太古城").kind).toBe("unresolved");
    expect(parseQuery("太古城", { estates: [] }).kind).toBe("unresolved");
  });
});

describe("new build", () => {
  it("reads the English forms as an age default", () => {
    for (const text of ["new", "new build", "newly built", "brand new"]) {
      const spec = applied(parseQuery(`${text} 3 bed`));
      expect(spec.filters.maxBuildingAge, text).toBe("5");
      expect(spec.filters.bedrooms, text).toBe("3");
    }
  });

  it("does not eat New Territories", () => {
    const spec = applied(parseQuery("New Territories 1 bed"));
    expect(spec.filters.regionId).toBe("30");
    expect(spec.filters.bedrooms).toBe("1");
    expect(spec.filters.maxBuildingAge).toBe("");
    expect(spec.unrecognised).toEqual([]);
  });

  it("does not eat a misspelt New Territories either", () => {
    const spec = applied(parseQuery("New Territores 3 bed"));
    expect(spec.filters.regionId).toBe("30");
    expect(spec.filters.maxBuildingAge).toBe("");
  });

  it("does not eat an estate name containing new", () => {
    const estates = [
      { estate_name_en: "New Territories Plaza", estate_name_zh: "新界廣場" },
    ];
    const spec = applied(
      parseQuery("New Territories Plaza 3 bed", { estates }),
    );
    expect(spec.estate?.name).toBe("New Territories Plaza");
    expect(spec.filters.maxBuildingAge).toBe("");
    expect(spec.filters.bedrooms).toBe("3");
  });

  it("applies the age and discloses primary market independently", () => {
    const both = applied(parseQuery("新盤 新樓"));
    expect(both.filters.maxBuildingAge).toBe("5");
    expect(both.ignored.join(" ")).toContain("Primary market");
    expect(both.ignored.join(" ")).not.toContain("no age filter");
  });

  it("combines the age with a place", () => {
    const spec = applied(parseQuery("new in TKO"));
    expect(spec.filters.subregionId).toBe("2010");
    expect(spec.filters.maxBuildingAge).toBe("5");
  });

  it("keeps newest as a sort, not an age filter", () => {
    const spec = applied(parseQuery("newest in TKO"));
    expect(spec.sort).toBe("latest_tx_date");
    expect(spec.filters.maxBuildingAge).toBe("");
  });

  it("carries the age through the URL", () => {
    const spec = applied(parseQuery("new 2 bed"));
    expect(spec.filters.bedrooms).toBe("2");
    const state = specToState(spec);
    const restored = searchStateFromParams(searchStateToSearch(state));
    expect(restored.filters.maxBuildingAge).toBe("5");
  });
});

describe("Chinese is written without spaces", () => {
  it("parses the slots out of a run of characters", () => {
    const spec = applied(parseQuery("大埔兩房"));
    expect(spec.filters.subregionId).toBe("3016");
    expect(spec.filters.bedrooms).toBe("2");

    const both = applied(parseQuery("大埔兩房600萬以下"));
    expect(both.filters.bedrooms).toBe("2");
    expect(both.filters.maxPrice).toBe("6000000");
    expect(both.filters.subregionId).toBe("3016");
  });

  it("treats common particles as filler, not unknowns", () => {
    const spec = applied(parseQuery("想搵大埔兩房"));
    expect(spec.filters.bedrooms).toBe("2");
    expect(spec.filters.subregionId).toBe("3016");
    expect(spec.unrecognised).toEqual([]);
  });

  it("parses a place followed by 樓盤 or a particle", () => {
    const northPoint = applied(parseQuery("北角樓盤"));
    expect(northPoint.filters.subregionId).toBe("1004");
    expect(northPoint.filters.districtId).toBe("100408");
    expect(applied(parseQuery("中環預算600萬以下")).filters.districtId).toBe(
      "100104",
    );
    expect(applied(parseQuery("天后要500至700呎")).filters.districtId).toBe(
      "100204",
    );
  });

  it("does not let a direction compound swallow a line name", () => {
    expect(applied(parseQuery("香港島南港島線")).filters.mtrLine).toBe(
      "South Island Line",
    );
    // The compound eats the line's first character: 九龍東 + 鐵線.
    expect(applied(parseQuery("九龍東鐵線")).filters.mtrLine).toBe(
      "East Rail Line",
    );
    // A direction immediately followed by a line whose first character it did
    // not swallow keeps both: east asks, the line applies.
    const east = parseQuery("九龍東觀塘綫");
    expect(east.spec?.filters.mtrLine).toBe("Kwun Tong Line");
    expect(east.kind).toBe("ambiguous");
    expect(east.direction).toBe("east");

    const north = applied(parseQuery("新界北東鐵線"));
    expect(north.filters.districtId).toBe("301502");
    expect(north.filters.mtrLine).toBe("East Rail Line");
  });

  it("resolves a five-word district label", () => {
    expect(
      applied(parseQuery("Tseung Kwan O Town Centre")).filters.districtId,
    ).toBe("201006");
  });

  it("finds line names, nets, sort words and age without spaces", () => {
    expect(applied(parseQuery("港島綫兩房")).filters.mtrLine).toBe(
      "Island Line",
    );
    const net = applied(parseQuery("40校網最平"));
    expect(net.filters.schoolNet).toBe("Sham Shui Po");
    expect(net.sort).toBe("latest_price");
    const age = applied(parseQuery("新樓兩房"));
    expect(age.filters.maxBuildingAge).toBe("5");
    expect(age.filters.bedrooms).toBe("2");
  });

  it("still recognises an estate glued to a bedroom count", () => {
    const estates = [
      { estate_name_en: "Taikoo Shing", estate_name_zh: "太古城" },
    ];
    const spec = applied(parseQuery("太古城兩房", { estates }));
    expect(spec.estate?.name).toBe("太古城");
    expect(spec.filters.bedrooms).toBe("2");
  });

  it("treats 區 as a suffix rather than an unknown word", () => {
    const spec = applied(parseQuery("大埔區兩房"));
    expect(spec.filters.subregionId).toBe("3016");
    expect(spec.filters.bedrooms).toBe("2");
    expect(spec.unrecognised).toEqual([]);
  });
});

describe("particles as filler", () => {
  it("drops 近 in front of a line name", () => {
    const spec = applied(parseQuery("近港島綫嘅西灣河"));
    expect(spec.filters.mtrLine).toBe("Island Line");
    expect(spec.filters.districtId).toBe("100405");
    expect(spec.unrecognised).toEqual([]);
  });
});

describe("area units", () => {
  it("reads 呎 as square feet", () => {
    const spec = applied(parseQuery("500至700呎 in 大埔"));
    expect(spec.filters.minNetArea).toBe("500");
    expect(spec.filters.maxNetArea).toBe("700");

    expect(applied(parseQuery("600呎以下")).filters.maxNetArea).toBe("600");
    expect(applied(parseQuery("800呎以上")).filters.minNetArea).toBe("800");
  });

  it("converts 平方米 to square feet", () => {
    // 1 m² = 10.7639104 ft².
    expect(applied(parseQuery("50平方米以上")).filters.minNetArea).toBe("538");
    const range = applied(parseQuery("50至70平方米"));
    expect(range.filters.minNetArea).toBe("538");
    expect(range.filters.maxNetArea).toBe("753");
    expect(applied(parseQuery("over 50 sqm")).filters.minNetArea).toBe("538");
  });

  it("reads a bare 呎 size as its decade band", () => {
    const spec = applied(parseQuery("2 bed 500呎 in 大埔"));
    expect(spec.filters.minNetArea).toBe("500");
    expect(spec.filters.maxNetArea).toBe("599");
    expect(spec.filters.subregionId).toBe("3016");
  });

  it("reads a bare metric size as its decade band", () => {
    // 50-59 m² is 538-635 ft².
    const spec = applied(parseQuery("2 bed 50平方米 in 大埔"));
    expect(spec.filters.minNetArea).toBe("538");
    expect(spec.filters.maxNetArea).toBe("635");
  });

  it("matches the band width to the number's precision", () => {
    expect(applied(parseQuery("550呎")).filters.maxNetArea).toBe("559");
    expect(applied(parseQuery("1200呎")).filters.maxNetArea).toBe("1299");
  });

  it("reports a bare number that a size word already overrode", () => {
    const spec = applied(parseQuery("500呎 細單位"));
    expect(spec.filters.maxNetArea).toBe("400");
    expect(spec.ignored.join(" ")).toContain("the size word applies");
  });

  it("accepts the metric unit aliases and the Chinese ceiling", () => {
    expect(applied(parseQuery("600平方米以下")).filters.maxNetArea).toBe(
      "6458",
    );
    expect(applied(parseQuery("50平米以上")).filters.minNetArea).toBe("538");
    expect(applied(parseQuery("50平方公尺以上")).filters.minNetArea).toBe(
      "538",
    );
    expect(applied(parseQuery("50 m2 以上")).filters.minNetArea).toBe("538");
  });

  it("rejects a descending converted range instead of applying it", () => {
    const parse = parseQuery("80至50平方米");
    expect(parse.spec?.filters.minNetArea ?? "").toBe("");
    expect(parse.spec?.filters.maxNetArea ?? "").toBe("");
  });
});

describe("compound district labels", () => {
  it("shows the component the user typed, not the joined label", () => {
    const zh = applied(parseQuery("石硤尾"));
    expect(zh.filters.districtId).toBe("200603");
    // The filter is the whole district, so the disclosure names it.
    expect(zh.applied.find((slot) => slot.field === "Location")?.value).toBe(
      "石硤尾 · district 又一村 / 石硤尾",
    );

    const en = applied(parseQuery("Shek Kip Mei"));
    expect(en.filters.districtId).toBe("200603");
    expect(en.applied.find((slot) => slot.field === "Location")?.value).toBe(
      "Shek Kip Mei · district Yau Yat Chuen / Shek Kip Mei",
    );
  });

  it("keeps the canonical spelling, including apostrophes and hyphens", () => {
    const value = applied(parseQuery("Jardine's Lookout")).applied.find(
      (slot) => slot.field === "Location",
    )?.value;
    expect(value).toBe(
      "Jardine's Lookout · district Happy Valley / Jardine's Lookout",
    );
    // This label ships with a double space before its slash.
    const padded = applied(parseQuery("Mid-Levels Central")).applied.find(
      (slot) => slot.field === "Location",
    )?.value;
    expect(padded).toBe(
      "Mid-Levels Central · district Mid-Levels Central / Admiralty",
    );
  });

  it("shows the typed component even when the typo fallback found it", () => {
    const spec = applied(parseQuery("shek kip mey"));
    expect(spec.filters.districtId).toBe("200603");
    const value = spec.applied.find((slot) => slot.field === "Location")?.value;
    expect(value).toBe("Shek Kip Mey · district Yau Yat Chuen / Shek Kip Mei");
    expect(value?.startsWith("Shek Kip Mey")).toBe(true);
  });

  it("does not disclose a district for a single-name place", () => {
    const value = applied(parseQuery("Tseung Kwan O")).applied.find(
      (slot) => slot.field === "Location",
    )?.value;
    expect(value).toBe("Tseung Kwan O · 將軍澳");
  });

  it("discloses a joined district reached through any component", () => {
    // Central is a component of "Sheung Wan / Central", not a single-name place.
    const central = applied(parseQuery("Central")).applied.find(
      (slot) => slot.field === "Location",
    )?.value;
    expect(central).toBe("Central · district Sheung Wan / Central");

    const yau = applied(parseQuery("Yau Yat Chuen")).applied.find(
      (slot) => slot.field === "Location",
    )?.value;
    expect(yau).toBe("Yau Yat Chuen · district Yau Yat Chuen / Shek Kip Mei");
  });

  it("does not repeat the district when the word is the district", () => {
    // 中上環 is the whole Chinese label of "Sheung Wan / Central".
    const value = applied(parseQuery("中上環")).applied.find(
      (slot) => slot.field === "Location",
    )?.value;
    expect(value).toBe("Sheung Wan / Central · 中上環");
  });

  it("leaves a subregion sharing a district name unsuffixed", () => {
    const value = applied(parseQuery("Kowloon City")).applied.find(
      (slot) => slot.field === "Location",
    )?.value;
    expect(value).toBe("Kowloon City · 九龍城");
  });

  it("still shows the canonical label for a single-name place", () => {
    const value = applied(parseQuery("Sha Tin")).applied.find(
      (slot) => slot.field === "Location",
    )?.value;
    expect(value).toBe("Sha Tin · 沙田");
  });
});

describe("Chinese belongs to v1, not to the model", () => {
  it("reads 兩房 and 六房 as bedrooms", () => {
    expect(applied(parseQuery("兩房 in 大埔")).filters.bedrooms).toBe("2");
    expect(applied(parseQuery("六房")).filters.bedrooms).toBe("4+");
    expect(applied(parseQuery("3房")).filters.bedrooms).toBe("3");
  });

  it("reads a Chinese price ceiling", () => {
    const spec = applied(parseQuery("600萬以下"));
    expect(spec.filters.maxPrice).toBe("6000000");
    expect(spec.filters.minPrice).toBe("");
    expect(spec.applied).toContainEqual({ field: "Price", value: "≤ HK$6M" });
  });

  it("reads a ceiling written in Chinese numerals", () => {
    expect(applied(parseQuery("五百萬以下")).filters.maxPrice).toBe("5000000");
    expect(applied(parseQuery("一千萬以下")).filters.maxPrice).toBe("10000000");
  });

  it("treats a leading 十/百/千 as one", () => {
    expect(applied(parseQuery("十萬以下")).filters.maxPrice).toBe("100000");
    expect(applied(parseQuery("兩百萬以下")).filters.maxPrice).toBe("2000000");
    expect(applied(parseQuery("三千萬以下")).filters.maxPrice).toBe("30000000");
  });

  it("reads 億 as a hundred million", () => {
    expect(applied(parseQuery("一億以上")).filters.minPrice).toBe("100000000");
  });

  it("reads a Chinese price floor", () => {
    expect(applied(parseQuery("800萬以上")).filters.minPrice).toBe("8000000");
  });

  it("reads a Chinese price range", () => {
    const spec = applied(parseQuery("500萬至800萬"));
    expect(spec.filters.minPrice).toBe("5000000");
    expect(spec.filters.maxPrice).toBe("8000000");
  });

  it("discloses that a neighbourhood filters its whole district", () => {
    const kwaiFong = applied(parseQuery("葵芳 300萬以下"));
    expect(kwaiFong.filters.districtId).toBe("301201");
    expect(
      kwaiFong.applied.find((slot) => slot.field === "Location")?.value,
    ).toBe("葵芳 · within Kwai Chung district (葵涌)");

    const laiKing = applied(parseQuery("荔景 3房 500-600萬"));
    expect(
      laiKing.applied.find((slot) => slot.field === "Location")?.value,
    ).toBe("荔景 · within Kwai Chung district (葵涌)");
    expect(laiKing.filters.minPrice).toBe("5000000");
    expect(laiKing.filters.maxPrice).toBe("6000000");

    // The district's own name needs no "within" note.
    expect(
      applied(parseQuery("葵涌")).applied.find(
        (slot) => slot.field === "Location",
      )?.value,
    ).toBe("Kwai Chung · 葵涌");

    // Nor does an abbreviation or the North disambiguation.
    expect(
      applied(parseQuery("TKO")).applied.find(
        (slot) => slot.field === "Location",
      )?.value,
    ).toBe("Tseung Kwan O · 將軍澳");
    expect(
      applied(parseQuery("North District")).applied.find(
        (slot) => slot.field === "Location",
      )?.value,
    ).toBe("North · 新界北");
  });

  it("reads a hyphen range with the unit written once", () => {
    for (const text of [
      "500-600萬",
      "500–600萬",
      "500~600萬",
      "五百-六百萬",
      "500-600 萬",
      "500 - 600 萬",
      "500.5-600.5萬",
    ]) {
      const spec = applied(parseQuery(text));
      const low = text.startsWith("500.5") ? "5005000" : "5000000";
      const high = text.startsWith("500.5") ? "6005000" : "6000000";
      expect(spec.filters.minPrice).toBe(low);
      expect(spec.filters.maxPrice).toBe(high);
      expect(spec.unrecognised).toEqual([]);
      expect(spec.ignored).toEqual([]);
    }
  });

  it("honours a direction written after a dashed range", () => {
    const ceiling = applied(parseQuery("500-600萬以下"));
    expect(ceiling.filters.minPrice).toBe("");
    expect(ceiling.filters.maxPrice).toBe("6000000");
    const floor = applied(parseQuery("500至600萬以上"));
    expect(floor.filters.minPrice).toBe("5000000");
    expect(floor.filters.maxPrice).toBe("");
  });

  it("keeps a hyphen price range beside bedrooms and a place", () => {
    const spec = applied(parseQuery("荔景 3房 500-600萬"));
    expect(spec.filters.bedrooms).toBe("3");
    expect(spec.filters.minPrice).toBe("5000000");
    expect(spec.filters.maxPrice).toBe("6000000");
    expect(spec.filters.districtId).toBe("301201");
    expect(spec.unrecognised).toEqual([]);
    expect(spec.ignored).toEqual([]);
  });

  it("does not turn a space-separated pair into a range", () => {
    // "2 500萬" is not "2萬–500萬": without a written separator the numbers
    // stay unreadable rather than inventing a range.
    const spec = applied(parseQuery("2 500萬 沙田"));
    expect(spec.filters.minPrice).toBe("");
    expect(spec.filters.maxPrice).toBe("");
    expect(spec.unrecognised).toContain("2");
  });

  it("reads the spoken range and floor variants", () => {
    expect(applied(parseQuery("500萬到800萬")).filters.minPrice).toBe(
      "5000000",
    );
    expect(applied(parseQuery("600萬或以下")).filters.maxPrice).toBe("6000000");
    expect(applied(parseQuery("600萬以內")).filters.maxPrice).toBe("6000000");
    expect(applied(parseQuery("六百萬樓下")).filters.maxPrice).toBe("6000000");
    expect(applied(parseQuery("五百萬起")).filters.minPrice).toBe("5000000");
  });

  it("reads a decimal 萬 amount", () => {
    expect(applied(parseQuery("1.5萬以上")).filters.minPrice).toBe("15000");
  });

  it("refuses to guess a bare 萬 amount", () => {
    const parse = parseQuery("600萬");
    expect(parse.kind).toBe("unresolved");
    expect(parse.spec?.filters.maxPrice ?? "").toBe("");
    expect(parse.spec?.ignored.join(" ")).toContain("以下");
  });

  it("reads the Chinese MTR line names, both 綫 and 線", () => {
    expect(applied(parseQuery("將軍澳綫")).filters.mtrLine).toBe(
      "Tseung Kwan O Line",
    );
    expect(applied(parseQuery("將軍澳線")).filters.mtrLine).toBe(
      "Tseung Kwan O Line",
    );
    expect(applied(parseQuery("東鐵線")).filters.mtrLine).toBe(
      "East Rail Line",
    );
    expect(applied(parseQuery("港島綫")).filters.mtrLine).toBe("Island Line");
  });

  it("reads Chinese sort words", () => {
    expect(applied(parseQuery("最平")).sort).toBe("latest_price");
    expect(applied(parseQuery("最活躍")).sort).toBe("tx_count_12m");
    expect(applied(parseQuery("最新")).sort).toBe("latest_tx_date");
    expect(applied(parseQuery("按名稱")).sort).toBe("name");
  });

  it("reads 校網 with the number on either side", () => {
    expect(applied(parseQuery("校網 40")).filters.schoolNet).toBe(
      "Sham Shui Po",
    );
    expect(applied(parseQuery("40校網")).filters.schoolNet).toBe(
      "Sham Shui Po",
    );
  });

  it("discloses Chinese concepts that have no data", () => {
    const view = applied(parseQuery("海景 in 大埔"));
    expect(view.ignored).toContain("View (no view data)");
    expect(view.filters.subregionId).toBe("3016");

    // An ignored-only query applies nothing, so it is unresolved by design.
    const said = (text: string) => {
      const parse = parseQuery(text);
      expect(parse.kind).toBe("unresolved");
      if (!parse.spec) throw new Error("expected disclosure");
      return parse.spec.ignored;
    };
    expect(said("車位")).toContain("Parking (no data)");
    expect(said("近地鐵")).toContain("MTR proximity (line-level data only)");
    expect(said("連傢俬")).toContain("Furnishing (no data)");
    // 新盤 is primary-market wording the data cannot answer; 新樓 is a filter.
    expect(said("新盤")[0]).toContain("Primary market");
    const newBuild = applied(parseQuery("新樓"));
    expect(newBuild.filters.maxBuildingAge).toBe("5");
    expect(newBuild.applied).toContainEqual({
      field: "Building age",
      value: "≤ 5 years",
      defaulted: true,
    });
    expect(said("安靜")).toContain("Quiet (no noise data)");
    expect(said("好校網")).toContain("School quality (net membership only)");
  });

  it("anchors a Chinese direction to the region named in front of it", () => {
    expect(applied(parseQuery("港島東")).filters.subregionId).toBe("1004");
    // East Kowloon covers three subregions, so it asks instead of guessing.
    const kowloon = parseQuery("九龍東");
    expect(kowloon.kind).toBe("ambiguous");
    expect(kowloon.spec?.hints.map((hint) => hint.label)).toEqual([
      "Kwun Tong",
      "Kai Tak",
      "Tseung Kwan O",
    ]);
  });

  it("names the direction in a Chinese question and can be anchored", () => {
    const bare = parseQuery("東");
    expect(bare.direction).toBe("east");
    expect(bare.question).toBe("East of which region?");

    const kowloon = parseQuery("九龍東");
    expect(kowloon.direction).toBe("east");
    expect(kowloon.question).toBe("East of which subregion?");

    // Answering with Kowloon must narrow to its eastern subregions, not apply
    // all of Kowloon.
    const refined = refineDirection(kowloon, "20");
    expect(refined.kind).toBe("ambiguous");
    expect(refined.spec?.hints.map((hint) => hint.label)).toEqual([
      "Kwun Tong",
      "Kai Tak",
      "Tseung Kwan O",
    ]);

    const island = refineDirection(parseQuery("東"), "10");
    expect(island.kind).toBe("applied");
    expect(island.spec?.filters.subregionId).toBe("1004");
  });

  it("keeps district names that merely look like directions", () => {
    expect(applied(parseQuery("港島西")).filters.districtId).toBe("100102");
    expect(applied(parseQuery("新界北")).filters.districtId).toBe("301502");
  });

  it("does not turn a place ending near a direction word into a direction", () => {
    for (const text of ["北角", "西貢", "東涌", "上水"]) {
      const parse = parseQuery(text);
      expect(parse.kind, text).toBe("applied");
      expect(parse.direction, text).toBeNull();
    }
  });

  it("parses the number edges the price tests skip", () => {
    expect(applied(parseQuery("九千九百萬以下")).filters.maxPrice).toBe(
      "99000000",
    );
    expect(applied(parseQuery("一千零五十萬以下")).filters.maxPrice).toBe(
      "10500000",
    );
    expect(applied(parseQuery("兩億以下")).filters.maxPrice).toBe("200000000");
    expect(applied(parseQuery("10萬以下")).filters.maxPrice).toBe("100000");
    expect(applied(parseQuery("0.5萬以上")).filters.minPrice).toBe("5000");
    // 0.07 * 100_000_000 is 7000000.000000001; without the round this would
    // stringify with that noise. Every 萬 decimal in range happens to land on an
    // integer after multiplication, so the 億 scale is the one that pins it.
    expect(applied(parseQuery("0.07億以下")).filters.maxPrice).toBe("7000000");
    // No trailing unit: not a supported amount, so no price is applied.
    expect(parseQuery("一萬五千").spec?.filters.maxPrice ?? "").toBe("");
    // A unit inside the numeral is the reachable malformed case.
    const compound = parseQuery("一億五千萬以下");
    expect(compound.spec?.filters.maxPrice ?? "").toBe("");
    expect(compound.spec?.filters.minPrice ?? "").toBe("");
  });

  it("asks which region a bare 東 means", () => {
    const parse = parseQuery("東");
    expect(parse.kind).toBe("ambiguous");
    expect(parse.question).toBe("East of which region?");
    expect(parse.spec?.hints.length).toBeGreaterThan(0);
  });

  it("refuses a Chinese city outside the market", () => {
    expect(parseQuery("深圳").kind).toBe("refused");
    expect(parseQuery("倫敦").kind).toBe("refused");
    expect(parseQuery("東京").kind).toBe("refused");
  });
});

describe("segmentation edge cases", () => {
  it("keeps simplified 万/亿 with their number", () => {
    expect(applied(parseQuery("五万以下")).filters.maxPrice).toBe("50000");
    expect(applied(parseQuery("1.5万以上")).filters.minPrice).toBe("15000");
    expect(applied(parseQuery("两万以下")).filters.maxPrice).toBe("20000");
    expect(applied(parseQuery("800万以上")).filters.minPrice).toBe("8000000");
  });

  it("keeps a Chinese range as one token", () => {
    const spec = applied(parseQuery("500至700萬大埔"));
    expect(spec.filters.minPrice).toBe("5000000");
    expect(spec.filters.maxPrice).toBe("7000000");
    expect(spec.filters.subregionId).toBe("3016");
  });

  it("does not split a place out of a longer unknown word", () => {
    expect(parseQuery("太古坊兩房").spec?.filters.subregionId ?? "").toBe("");
    expect(parseQuery("大埔滘兩房").spec?.filters.subregionId ?? "").toBe("");
  });

  it("does not resolve an estate name without the estate list", () => {
    expect(parseQuery("太古城兩房").spec?.filters.districtId ?? "").toBe("");
  });
});

describe("segmentation fixes from the random sample", () => {
  it("resolves 中環 now that the merged Chinese label has aliases", () => {
    const spec = applied(parseQuery("中環兩房"));
    expect(spec.filters.districtId).toBe("100104");
    expect(spec.filters.bedrooms).toBe("2");
  });

  it("allows an unknown adjective before a size word", () => {
    const spec = applied(parseQuery("大埔靚單位"));
    expect(spec.filters.subregionId).toBe("3016");
    expect(spec.unrecognised).toEqual(["靚"]);
  });

  it("parses a net and a line in one sentence", () => {
    const spec = applied(parseQuery("校網41將軍澳綫"));
    expect(spec.filters.schoolNet).toBe("Kowloon City");
    expect(spec.filters.mtrLine).toBe("Tseung Kwan O Line");
  });
});


describe("grain routing", () => {
  it("marks unit slots so the estate view can hand the sentence to Units", () => {
    expect(specHasUnitSlots(applied(parseQuery("兩房 沙田")))).toBe(true);
    expect(specHasUnitSlots(applied(parseQuery("600萬以下 沙田")))).toBe(true);
    expect(specHasUnitSlots(applied(parseQuery("500尺 沙田")))).toBe(true);
    expect(specHasUnitSlots(applied(parseQuery("每尺一萬五以下 沙田")))).toBe(
      true,
    );
    expect(specHasUnitSlots(applied(parseQuery("island line 沙田")))).toBe(
      false,
    );
    expect(specHasUnitSlots(applied(parseQuery("new 沙田")))).toBe(false);
    expect(
      specHasUnitSlots(applied(parseQuery("太古城", { estates: ESTATES }))),
    ).toBe(false);
  });
});
