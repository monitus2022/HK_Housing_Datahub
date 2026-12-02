import { describe, expect, it } from "vitest";
import {
  MTR_LINES,
  SCHOOL_NETS,
  editDistance,
  maxDistance,
  normalise,
  resolvePhrase,
} from "./gazetteer";
import { DISTRICTS, SUBREGIONS } from "./geo";

describe("vocabulary", () => {
  it("publishes every MTR line with a name", () => {
    expect(MTR_LINES).toHaveLength(8);
    expect(MTR_LINES.every((line) => line.en.length > 0)).toBe(true);
    expect(MTR_LINES.some((line) => line.en === "Tseung Kwan O Line")).toBe(
      true,
    );
  });

  it("publishes school nets with an id and at least one name", () => {
    expect(SCHOOL_NETS.length).toBeGreaterThan(30);
    expect(SCHOOL_NETS.every((net) => net.id && (net.en || net.zh))).toBe(true);
  });
});

describe("normalisation", () => {
  it("folds case, punctuation, ampersands and spacing", () => {
    expect(normalise("  Central & Western  ")).toBe("central and western");
    // Fullwidth ampersand from a Chinese IME must fold the same way.
    expect(normalise("Central ＆ Western")).toBe("central and western");
    expect(normalise("ＴＳＵＥＮ　ＷＡＮ")).toBe("tsuen wan");
  });
});

describe("place resolution", () => {
  it("refuses places outside Hong Kong instead of guessing", () => {
    expect(resolvePhrase("shenzhen")).toEqual({
      kind: "out-of-scope",
      term: "shenzhen",
    });
    expect(resolvePhrase("深圳").kind).toBe("out-of-scope");
    expect(resolvePhrase("Macau").kind).toBe("out-of-scope");
  });

  it("resolves abbreviations that have one meaning", () => {
    const tko = resolvePhrase("TKO");
    expect(tko.kind).toBe("resolved");
    if (tko.kind !== "resolved") return;
    expect(tko.candidate.scope.subregionId).toBe("2010");
    expect(tko.via).toBe("abbreviation");

    const tw = resolvePhrase("TW");
    expect(tw.kind).toBe("resolved");
    if (tw.kind !== "resolved") return;
    expect(tw.candidate.scope.subregionId).toBe("3011");
  });

  it("returns both candidates for a genuine abbreviation collision", () => {
    const outcome = resolvePhrase("KT");
    expect(outcome.kind).toBe("ambiguous");
    if (outcome.kind !== "ambiguous") return;
    expect(outcome.via).toBe("abbreviation");
    expect(outcome.candidates.map((c) => `${c.level}:${c.id}`).sort()).toEqual([
      "district:200903",
      "subregion:2007",
    ]);
  });

  it("resolves exact English, Chinese and alias labels", () => {
    const happy = resolvePhrase("Happy Valley");
    expect(happy.kind).toBe("resolved");
    if (happy.kind !== "resolved") return;
    expect(happy.candidate.scope.districtId).toBeDefined();

    const island = resolvePhrase("香港島");
    expect(island.kind).toBe("resolved");
    if (island.kind !== "resolved") return;
    expect(island.candidate.level).toBe("region");
  });

  it("resolves the names residents use, not only the mart labels", () => {
    // The mart calls LOHAS Park 康城; people say 日出康城.
    const lohas = resolvePhrase("日出康城");
    expect(lohas.kind).toBe("resolved");
    if (lohas.kind !== "resolved") return;
    expect(lohas.candidate.scope.districtId).toBe("201005");

    const central = resolvePhrase("中環");
    expect(central.kind).toBe("resolved");
    if (central.kind !== "resolved") return;
    expect(central.candidate.scope.districtId).toBe("100104");
  });

  it("resolves the shorthand for Hong Kong Island", () => {
    const island = resolvePhrase("港島");
    expect(island.kind).toBe("resolved");
    if (island.kind !== "resolved") return;
    expect(island.candidate.scope.regionId).toBe("10");
    expect(island.candidate.level).toBe("region");
    expect(island.via).toBe("exact");

    // 港島西 is a district and must not collapse into the new region alias.
    const west = resolvePhrase("港島西");
    expect(west.kind).toBe("resolved");
    if (west.kind !== "resolved") return;
    expect(west.candidate.scope.districtId).toBe("100102");
  });

  it("prefers the broader level when a label exists at two levels", () => {
    const shaTin = resolvePhrase("Sha Tin");
    expect(shaTin.kind).toBe("resolved");
    if (shaTin.kind !== "resolved") return;
    expect(shaTin.candidate.level).toBe("subregion");
    expect(shaTin.candidate.id).toBe("3017");
  });

  it("tolerates a typo when the best match is unique", () => {
    for (const typo of ["shaitn", "shamtin"]) {
      const outcome = resolvePhrase(typo);
      expect(outcome.kind).toBe("resolved");
      if (outcome.kind !== "resolved") continue;
      expect(outcome.via).toBe("fuzzy");
      expect(outcome.candidate.scope.subregionId).toBe("3017");
    }
  });

  it("asks instead of guessing when a rival is inside the margin", () => {
    // Tsuen Wan is one edit away, Tuen Mun two. Silently picking the closer
    // one would apply the wrong subregion filter.
    const tsuenWan = resolvePhrase("tuen wan");
    expect(tsuenWan.kind).toBe("ambiguous");
    if (tsuenWan.kind !== "ambiguous") return;
    expect(tsuenWan.via).toBe("fuzzy");
    expect(tsuenWan.candidates.map((c) => c.id).sort()).toEqual([
      "3011",
      "3013",
    ]);

    const hangHau = resolvePhrase("han hau");
    expect(hangHau.kind).toBe("ambiguous");
    if (hangHau.kind !== "ambiguous") return;
    expect(hangHau.candidates.map((c) => c.id).sort()).toEqual([
      "100204",
      "201001",
    ]);
  });

  it("does not fuzzy-match nonsense", () => {
    expect(resolvePhrase("qwepoiqwepoi").kind).toBe("unresolved");
    expect(resolvePhrase("").kind).toBe("unresolved");
  });
});

describe("neighbourhood and station aliases", () => {
  it("resolves a neighbourhood inside an existing district", () => {
    for (const [term, districtId] of [
      ["葵芳", "301201"],
      ["荔景", "301201"],
      ["堅尼地城", "100102"],
      ["大圍", "301702"],
      ["數碼港", "100303"],
    ] as const) {
      const outcome = resolvePhrase(term);
      expect(outcome.kind).toBe("resolved");
      if (outcome.kind !== "resolved") continue;
      expect(outcome.candidate.scope.districtId).toBe(districtId);
    }
  });

  it("asks about 半山 instead of guessing a Mid-Levels district", () => {
    const outcome = resolvePhrase("半山");
    expect(outcome.kind).toBe("ambiguous");
    if (outcome.kind !== "ambiguous") return;
    expect(outcome.via).toBe("area");
    expect(outcome.candidates.map((candidate) => candidate.id).sort()).toEqual([
      "100101",
      "100103",
    ]);
  });

  it("reads a station suffix as its underlying place", () => {
    for (const [term, districtId] of [
      ["奧運站", "200505"],
      ["葵芳站", "301201"],
      ["香港站", "100104"],
    ] as const) {
      const outcome = resolvePhrase(term);
      expect(outcome.kind).toBe("resolved");
      if (outcome.kind !== "resolved") continue;
      expect(outcome.candidate.scope.districtId).toBe(districtId);
    }
    // A subregion base is still a place, not a region.
    const shaTin = resolvePhrase("沙田站");
    expect(shaTin.kind).toBe("resolved");
    if (shaTin.kind === "resolved") {
      expect(shaTin.candidate.scope.subregionId).toBe("3017");
    }
  });

  it("does not fuzzy-match an unknown station", () => {
    expect(resolvePhrase("xx站").kind).toBe("unresolved");
  });
});

describe("district coverage", () => {
  it("reaches every district from at least one of its labels", () => {
    const regionOf = new Map(
      SUBREGIONS.map((subregion) => [subregion.id, subregion.regionId]),
    );
    const misses: string[] = [];
    for (const district of DISTRICTS) {
      const labels = [
        district.en,
        district.zh,
        ...(district.aliases ?? []),
      ].filter((label): label is string => Boolean(label));
      const covered = labels.some((label) => {
        const outcome = resolvePhrase(label);
        const scopes =
          outcome.kind === "resolved"
            ? [outcome.candidate.scope]
            : outcome.kind === "ambiguous"
              ? outcome.candidates.map((candidate) => candidate.scope)
              : [];
        return scopes.some(
          (scope) =>
            scope.districtId === district.id ||
            scope.subregionId === district.subregionId ||
            scope.regionId === regionOf.get(district.subregionId),
        );
      });
      if (!covered) misses.push(`${district.id} ${district.en}`);
    }
    expect(misses).toEqual([]);
  });

  it("pins the North district's English handle", () => {
    const outcome = resolvePhrase("North District");
    expect(outcome.kind).toBe("resolved");
    if (outcome.kind !== "resolved") return;
    expect(outcome.candidate.scope.districtId).toBe("301502");
  });
});

describe("direction handling", () => {
  it("asks which region for a bare direction", () => {
    const outcome = resolvePhrase("east");
    expect(outcome.kind).toBe("ambiguous");
    if (outcome.kind !== "ambiguous") return;
    expect(outcome.via).toBe("direction");
    expect(outcome.candidates.every((c) => c.level === "region")).toBe(true);
    expect(outcome.candidates.map((c) => c.id).sort()).toEqual([
      "10",
      "20",
      "30",
    ]);
  });

  it("uses the current cascade as the anchor", () => {
    const eastern = resolvePhrase("east", { regionId: "10" });
    expect(eastern.kind).toBe("resolved");
    if (eastern.kind !== "resolved") return;
    expect(eastern.candidate.scope.subregionId).toBe("1004");

    const nt = resolvePhrase("east", { regionId: "30" });
    expect(nt.kind).toBe("ambiguous");
    if (nt.kind !== "ambiguous") return;
    expect(nt.candidates.map((c) => c.id).sort()).toEqual(["3010", "3017"]);
  });

  it("accepts the region in the utterance", () => {
    const outcome = resolvePhrase("kowloon east");
    expect(outcome.kind).toBe("ambiguous");
    if (outcome.kind !== "ambiguous") return;
    expect(outcome.candidates.map((c) => c.id).sort()).toEqual([
      "2007",
      "2010",
      "2011",
    ]);
  });

  it("treats a direction with no cell for the anchor as unresolved", () => {
    expect(resolvePhrase("north", { regionId: "10" }).kind).toBe("unresolved");
  });
});

describe("edit distance", () => {
  it("agrees with hand-computed distances", () => {
    expect(editDistance("sha tin", "sha tin")).toBe(0);
    expect(editDistance("shamtin", "sha tin")).toBe(1);
    expect(editDistance("shaitn", "sha tin")).toBe(2);
  });

  it("scales the budget with length", () => {
    expect(maxDistance(3)).toBe(1);
    expect(maxDistance(6)).toBe(2);
    expect(maxDistance(12)).toBe(3);
  });
});
