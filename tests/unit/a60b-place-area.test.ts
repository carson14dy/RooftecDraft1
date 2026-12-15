import { describe, expect, it } from "vitest";

import { addressOf, censusCityState, propertyFor, type Place } from "../../app/shell/lead-sheets/place";

const missoula = { id: "a1", name: "Missoula, MT", state: "MT" };
const census: Place = { kind: "census", text: "123 MAIN ST", match: { address: "123 MAIN ST, HAMILTON, MT, 59840", point: { lat: 46.2, lng: -114.1 }, sourceId: null } };
const city: Place = { kind: "city", text: "100 N Phillips Ave", candidate: { address: "100 N PHILLIPS AVE", score: 99, sourceId: "c1", display: { lat: 43.5, lng: -96.7 } }, census: null };
const typed: Place = { kind: "typed", text: " 5 Oak St " };
const pin: Place = { kind: "pin", text: "9 Pine Rd", point: { lat: 46.8, lng: -114 }, building: null };

describe("A60b lead-sheet place with and without an area", () => {
  it("no area is exactly today's Sioux Falls, SD", () => {
    expect(propertyFor(census)).toMatchObject({ addressLine: "123 MAIN ST", city: "Sioux Falls", state: "SD" });
    expect(propertyFor(city)).toMatchObject({ city: "Sioux Falls", state: "SD", citySourceId: "c1" });
    expect(propertyFor(typed)).toEqual({ addressLine: "5 Oak St", city: "Sioux Falls", state: "SD" });
    expect(propertyFor(pin)).toMatchObject({ addressLine: "9 Pine Rd", city: "Sioux Falls", locationSource: "manual_pin" });
    expect(addressOf(null, "5 Oak St")).toEqual({ addressLine: "5 Oak St", city: "Sioux Falls" });
    expect(addressOf(typed, "")).toEqual({ addressLine: "5 Oak St", city: "Sioux Falls" });
  });
  it("the Sioux Falls area is exactly no area, on every branch", () => {
    const sf = { id: "s1", name: "Sioux Falls, SD", state: "SD", dataRegionKey: "us-sd-sioux-falls" };
    const other = { kind: "census", text: "1 X ST", match: { address: "1 X ST, HAMILTON, MT, 59840", point: { lat: 46.2, lng: -114.1 }, sourceId: null } } as Place;
    for (const p of [census, other, city, typed, pin]) {
      expect(propertyFor(p, sf)).toEqual(propertyFor(p));
      expect(addressOf(p, "", sf)).toEqual(addressOf(p, ""));
    }
    expect(propertyFor(census, sf)).toMatchObject({ city: "Sioux Falls", state: "SD" });
    expect(addressOf(null, "5 Oak St", sf)).toEqual(addressOf(null, "5 Oak St"));
  });
  it("a Census match uses its own city and state; the area's when the address does not say", () => {
    expect(propertyFor(census, missoula)).toMatchObject({ addressLine: "123 MAIN ST", city: "Hamilton", state: "MT" });
    expect(censusCityState("5 ELM ST", missoula)).toEqual({ city: "Missoula", state: "MT" });
    expect(censusCityState("5 ELM ST, KALISPELL, MT, 59901", missoula)).toEqual({ city: "Kalispell", state: "MT" });
  });
  it("a City candidate stays Sioux Falls, a typed address and a pin take the area", () => {
    expect(propertyFor(city, missoula)).toMatchObject({ city: "Sioux Falls", state: "SD" });
    expect(propertyFor(typed, missoula)).toEqual({ addressLine: "5 Oak St", city: "Missoula", state: "MT" });
    expect(propertyFor(pin, missoula)).toMatchObject({ addressLine: "9 Pine Rd", city: "Missoula" });
    expect(addressOf(null, "5 Oak St", missoula)).toEqual({ addressLine: "5 Oak St", city: "Missoula" });
    expect(addressOf(census, "", missoula)).toMatchObject({ city: "Hamilton" });
  });
});
