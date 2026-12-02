import { describe, expect, it } from "vitest";
import {
  estateIdFromSearch,
  searchViewFromSearch,
  withEstateParam,
  withViewParam,
} from "./urlState";

describe("estateIdFromSearch", () => {
  it("reads and trims the estate parameter", () => {
    expect(estateIdFromSearch("?estate=E1")).toBe("E1");
    expect(estateIdFromSearch("?foo=1&estate=%20E2%20")).toBe("E2");
  });

  it("returns null when the parameter is absent or empty", () => {
    expect(estateIdFromSearch("")).toBeNull();
    expect(estateIdFromSearch("?estate=")).toBeNull();
    expect(estateIdFromSearch("?estate=%20")).toBeNull();
  });
});

describe("withEstateParam", () => {
  it("sets the estate parameter and keeps other parameters", () => {
    expect(withEstateParam("?view=map", "E1")).toBe("?view=map&estate=E1");
    expect(withEstateParam("", "E1")).toBe("?estate=E1");
  });

  it("removes the estate parameter and drops an empty query", () => {
    expect(withEstateParam("?estate=E1", null)).toBe("");
    expect(withEstateParam("?estate=E1&view=map", null)).toBe("?view=map");
  });
});

describe("searchViewFromSearch", () => {
  it("reads an explicit view", () => {
    expect(searchViewFromSearch("?view=units")).toEqual({
      view: "units",
      legacy: false,
    });
    expect(searchViewFromSearch("?view=estates")?.view).toBe("estates");
    expect(searchViewFromSearch("?view=trends")?.view).toBe("trends");
  });

  it("routes legacy unit filters to Units", () => {
    expect(searchViewFromSearch("?minPrice=1&bedrooms=2")).toEqual({
      view: "units",
      legacy: true,
    });
    expect(searchViewFromSearch("?from=2025-01-01")?.view).toBe("units");
    expect(searchViewFromSearch("?usort=price")?.view).toBe("units");
  });

  it("does not route a plain estate link", () => {
    expect(searchViewFromSearch("?district=D1&mtr=Island%20Line")).toBeNull();
    expect(searchViewFromSearch("")).toBeNull();
  });

  it("lets an explicit estate view win over stale unit params", () => {
    expect(
      searchViewFromSearch("?view=estates&minPrice=1&bedrooms=2"),
    ).toEqual({ view: "estates", legacy: false });
  });
});

describe("withViewParam", () => {
  it("sets, replaces and removes the view without touching other params", () => {
    expect(withViewParam("?minPrice=1", "units")).toBe(
      "?minPrice=1&view=units",
    );
    expect(withViewParam("?view=units", "estates")).toBe("?view=estates");
    expect(withViewParam("?view=units", null)).toBe("");
  });
});
