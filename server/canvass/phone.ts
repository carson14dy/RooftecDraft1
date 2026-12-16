import type express from "express";
import type pg from "pg";

import { distinctParcels, streetNameWord } from "@rooftec/domain";

import { type Action, type Actor, can } from "../authorize";
import { type Handler } from "../http";

/**
 * The canvass phone's server answer (A42c T1): the viewer's doors, the company's Do-not-knock list near them, the server's time and the viewer's
 * licence, so the phone can walk its doors with no signal. It never carries an owner name, an owner's mailing address, a permit's contractor, a
 * phone or an email, for any role: the only City field read is the parcel's site address, through the role's own parcel view, and only for a role
 * that holds city.read (the drawer's rule, server/map/drawer.ts).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;
export type LicenceOf = (c: pg.PoolClient) => Promise<{ onFile: boolean; number: string | null; expiresOn: string | null }>;

/** The most doors one answer holds: the assignment cap (SELECTION_LIMIT in routes.ts). */
export const PHONE_DOOR_LIMIT = 500;
/** How far past the doors' box the Do-not-knock points reach, in metres. */
export const DNK_MARGIN_M = 500;

const PARCEL_VIEW = { site: "city_parcel_site", owner: "city_parcel_owner", private: "city_parcel_private" } as const;
/** The role's own parcel view: the database repeats can(). Only the site columns are ever selected from it. */
const viewOf = (a: Actor) => (can(a, "city.private") ? PARCEL_VIEW.private : can(a, "city.owner") ? PARCEL_VIEW.owner : PARCEL_VIEW.site);

const houseOf = (line: string): number | null => {
  const m = /^\s*(\d+)/.exec(line);
  return m ? Number(m[1]) : null;
};
const streetOf = (line: string): string => line.replace(/^\s*\d[\dA-Za-z-]*\s+/, "").trim().toUpperCase().replace(/\s+/g, " ");

/**
 * The walk order: the parsed street name, then the house number (even and odd as they come), then the doors with no address (or none that parses)
 * last, by latitude then longitude. Ties fall to the id so the order is the same every time. Pure; the input is not changed.
 */
export function orderDoors<T extends { id: string; lat: number; lng: number; address: string | null }>(doors: readonly T[]): T[] {
  const keyed = doors.map((d) => {
    const line = d.address?.trim() ?? "";
    const house = line === "" ? null : houseOf(line);
    const street = house === null ? "" : streetOf(line);
    return { d, house, street, word: street === "" ? "" : (streetNameWord(line) ?? street).toUpperCase() };
  });
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  keyed.sort((p, q) => {
    const pa = p.house !== null && p.street !== "";
    const qa = q.house !== null && q.street !== "";
    if (pa !== qa) return pa ? -1 : 1;
    if (pa) return cmp(p.word, q.word) || cmp(p.street, q.street) || p.house! - q.house! || cmp(p.d.id, q.d.id);
    return p.d.lat - q.d.lat || p.d.lng - q.d.lng || cmp(p.d.id, q.d.id);
  });
  return keyed.map((k) => k.d);
}

interface DoorRow {
  id: string;
  lat: number;
  lng: number;
  primaryUse: string | null;
  status: string | null;
  statusAt: Date | null;
}

export function registerPhoneRoutes(api: express.Router, route: Route, licenceOf: LicenceOf): void {
  api.get("/canvass/phone", route("canvass.record", async (_req, a, c) => {
    const me = await c.query<{ id: string; role: string; time_zone: string; name: string | null; asof: Date }>(
      `select m.id, m.role, co.time_zone, (select name from company_member_names() where user_id = app_user_id()) as name, now() as asof
         from membership m join company co on co.id = m.company_id
        where m.user_id = app_user_id() and m.revoked_at is null`,
    );
    const mine = me.rows[0]!;
    const licence = await licenceOf(c);

    // The buildings whose latest assignment is this member: residential, still standing. Latest status read raw (this role records, so it sees Do not knock).
    const found = await c.query<DoorRow & { total: number }>(
      `with assigned as (select distinct on (building_id) building_id, assigned_to from canvass_event where kind = 'assign' order by building_id, seq desc),
            status as (select distinct on (building_id) building_id, status, at from canvass_event where kind = 'status' order by building_id, seq desc),
            mine as (select b.id, st_y(b.location) as lat, st_x(b.location) as lng, b.primary_use as "primaryUse", s.status, s.at as "statusAt"
                       from assigned a join building_index b on b.id = a.building_id left join status s on s.building_id = b.id
                      where a.assigned_to = $1 and b.gone_at is null and b.residential)
       select *, (select count(*)::int from mine) as total from mine order by id limit ${PHONE_DOOR_LIMIT}`,
      [mine.id],
    );
    const total = found.rows[0]?.total ?? 0;

    // One set-based read of the site address for every door, through the role's own parcel view; a door in exactly one parcel gets that parcel's address.
    const addressOf = new Map<string, string>();
    if (can(a, "city.read") && found.rows.length > 0) {
      const parcels = await c.query<{ door: string; object_id: string; parcel_id: string | null; address: string | null }>(
        `select d.id as door, v.object_id, v.parcel_id, v.address
           from unnest($1::uuid[], $2::float8[], $3::float8[]) as d(id, lat, lng)
           join building_index bi on bi.id = d.id and not bi.sample -- sample 2b: a sample door never takes a real parcel's address
           cross join lateral city_parcel_keys_at(d.lng, d.lat) as o(region_key, object_id)
           join ${viewOf(a)} v on v.region_key = o.region_key and v.object_id = o.object_id`,
        [found.rows.map((r) => r.id), found.rows.map((r) => r.lat), found.rows.map((r) => r.lng)],
      );
      const byDoor = new Map<string, typeof parcels.rows>();
      for (const p of parcels.rows) byDoor.set(p.door, [...(byDoor.get(p.door) ?? []), p]);
      for (const [door, list] of byDoor) {
        const one = list[0];
        if (one && distinctParcels(list.map((p) => ({ parcelId: p.parcel_id, objectId: Number(p.object_id) }))) === 1 && (one.address ?? "").trim() !== "") {
          addressOf.set(door, one.address!.trim());
        }
      }
    }

    const doors = orderDoors(found.rows.map((r) => ({
      id: r.id,
      lat: r.lat,
      lng: r.lng,
      primaryUse: r.primaryUse,
      status: r.status,
      statusAt: r.statusAt ? new Date(r.statusAt).toISOString() : null,
      dnk: r.status === "do_not_knock",
      address: addressOf.get(r.id) ?? null,
    })));

    // The company's Do-not-knock buildings (a building's latest status is Do not knock), and those inside the doors' box plus the margin.
    const dnkAll = await c.query<{ id: string; lat: number; lng: number }>(
      `select b.id, st_y(b.location) as lat, st_x(b.location) as lng
         from (select distinct on (building_id) building_id, status from canvass_event where kind = 'status' order by building_id, seq desc) s
         join building_index b on b.id = s.building_id
        where s.status = 'do_not_knock' order by b.id`,
    );
    let points: Array<{ id: string; lat: number; lng: number }> = [];
    if (doors.length > 0) {
      const lats = doors.map((d) => d.lat);
      const lngs = doors.map((d) => d.lng);
      const south = Math.min(...lats);
      const north = Math.max(...lats);
      const west = Math.min(...lngs);
      const east = Math.max(...lngs);
      const dLat = DNK_MARGIN_M / 111_320;
      const dLng = DNK_MARGIN_M / (111_320 * Math.cos(((south + north) / 2) * (Math.PI / 180)));
      points = dnkAll.rows
        .filter((p) => p.lat >= south - dLat && p.lat <= north + dLat && p.lng >= west - dLng && p.lng <= east + dLng)
        .map((p) => ({ id: p.id, lat: p.lat, lng: p.lng }));
    }

    return {
      body: {
        asOf: new Date(mine.asof).toISOString(),
        me: { membershipId: mine.id, name: mine.name ?? "", role: mine.role, timeZone: mine.time_zone, licence: { onFile: licence.onFile, expiresOn: licence.expiresOn } },
        doors,
        // How many doors are assigned before the 500 cap. Not named "total": that word is a money key to the role sweeps (A15).
        assigned: total,
        dnk: { ids: dnkAll.rows.map((p) => p.id), points },
      },
    };
  }));
}
