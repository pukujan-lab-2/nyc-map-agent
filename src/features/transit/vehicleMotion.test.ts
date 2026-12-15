import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { estimateTrain, type LiveTrip, type StaticSystem, type Vehicle } from "./model";
import { ProgressTracker } from "./monotonic";
import { nearbyLeaders, VehicleMotion } from "./vehicleMotion";
import { heldLabel, heldTrains } from "../../lib/transit/holds";
import { heldNotices } from "./lineNotices";
import { BusEstimator } from "./busEstimate";
import { groupReports } from "../../../scripts/transit-replay";
import { lookupFrom } from "./history";

const sys: StaticSystem = JSON.parse(readFileSync(new URL("../../../public/transit/subway.json", import.meta.url), "utf8")) as StaticSystem;
const trip: LiveTrip = { id: "local", route: "7", dir: 0, at: "710N", st: 1, vt: 1000, stops: [["710N",1000,1020],["709N",1090]] };
const base = estimateTrain(sys, trip, 1000)!;
const metres = (a: Vehicle, b: Vehicle) => Math.hypot((a.lon-b.lon)*84360, (a.lat-b.lat)*111320);

it("releases the 7 after its old stop report expires without changing the countdown", () => {
  const v = estimateTrain(sys, trip, 1049)!;
  expect(v.eta).toBe(1090);
  expect(v.stopped).toBeUndefined();
  expect(metres(v,base)).toBeGreaterThan(100);
});

it("learns dwell when departure is missing and keeps explicit departures", () => {
  const hist = lookupFrom(new Map([["7",[{dir:0,from:"710N",to:"710N",n:45,kind:"dwell",median:35,p80:40}]]]));
  expect(estimateTrain(sys,{...trip,stops:[["710N",1000],["709N",1150]]},1030,undefined,hist)?.stopped?.t).toBe(1035);
  expect(estimateTrain(sys,trip,1030,undefined,hist)?.stopped).toBeUndefined();
});

it("separates directions and express markers and avoids false leaders", () => {
  const reverse = estimateTrain(sys,{...trip,at:"710S",stops:[["710S",1000],["711S",1090]]},1000)!;
  const express = estimateTrain(sys,{...trip,route:"7X",id:"express"},1000)!;
  expect(metres(base,reverse)).toBeGreaterThan(12);
  expect(metres(base,express)).toBeGreaterThan(6);
  const trailing = {...base,key:"follower",progress:base.progress!-100};
  expect(nearbyLeaders([base,trailing],1000).get("follower")).toBe(base.key);
  expect(nearbyLeaders([express,trailing,reverse],1000).size).toBe(0);
  expect(nearbyLeaders([base,trailing],1100).size).toBe(0);
});

it("does not imply a blockage for an overdue express or keep an expired report", () => {
  const t: LiveTrip = {...trip, route:"7X",id:"delayed",st:2,at:"707N",stops:[["707N",1000],["702N",1500]]};
  for (let at=1000;at<1180;at+=30) heldTrains({at,trips:[{...t,vt:at}]});
  const h = heldTrains({at:1180,trips:[{...t,vt:1180}]}).get(t.id)!;
  expect(heldLabel(h,undefined,1180000)).toBe("Delayed 3 min");
  expect(heldNotices("7",[h],sys,1180)[0].title).toBe("7 Express train delayed before Junction Blvd");
  expect(heldTrains({at:1210,trips:[t]}).size).toBe(0);
});

it("records ordered stop predictions separately for local and express trips", () => {
  const data = groupReports(1000,{trips:[trip,{...trip,route:"7X",id:"x"}]});
  expect(data["7"]).toMatchObject([{id:"local",vt:1000,stops:trip.stops,estimate:{next:"709N"}}]);
  expect(data["7X"]).toMatchObject([{id:"x"}]);
});

it("bounds the bus correction after 30 seconds without GPS", () => {
  const b = new BusEstimator();
  b.setRoute({route:"Q32",lines:[[[-73.9,40.7],[-73.9,40.73]]],stops:[]});
  const fix = (t:number,m:number) => b.report({id:"b",route:"Q32",lat:40.7+m/111320,lon:-73.9,bearing:0,t},t);
  fix(0,0);
  let last = 40.7;
  for(let i=0;i<750;i++) {
    if (i===450) fix(30,210);
    const lat=b.frame("b",i/15)!.lat;
    expect((lat-last)*111320*15).toBeLessThanOrEqual(15.001);
    last=lat;
  }
});

// December 14 public feed at 74 St, restricted to the first stops used here.
const samples: Array<{at:number;trips:LiveTrip[]}> = [
  {"at":1797290213,"trips":[{"id":"106950_7..N","route":"7","dir":0,"stops":[["710N",1797290269,1797290329],["709N",1797290399,1797290419],["708N",1797290489,1797290509],["707N",1797290549,1797290569]],"at":"710N","st":2,"vt":1797290202},{"id":"107150_7X..N","route":"7X","dir":0,"stops":[["712N",1797290232,1797290262],["707N",1797290472,1797290562],["702N",1797290772,1797290832],["701N",1797290961]],"at":"712N","st":0,"vt":1797290199},{"id":"108600_7..S","route":"7","dir":0,"stops":[["710S",1797290288,1797290308],["711S",1797290348,1797290368],["712S",1797290438,1797290458],["713S",1797290558,1797290578]],"at":"710S","st":2,"vt":1797290195}]},
  {"at":1797290270,"trips":[{"id":"106950_7..N","route":"7","dir":0,"stops":[["710N",1797290269,1797290329],["709N",1797290399,1797290419],["708N",1797290489,1797290509],["707N",1797290549,1797290569]],"at":"710N","st":0,"vt":1797290252},{"id":"107150_7X..N","route":"7X","dir":0,"stops":[["712N",1797290232,1797290262],["707N",1797290472,1797290562],["702N",1797290772,1797290832],["701N",1797290961]],"at":"712N","st":1,"vt":1797290216},{"id":"108600_7..S","route":"7","dir":0,"stops":[["710S",1797290358,1797290378],["711S",1797290418,1797290438],["712S",1797290508,1797290528],["713S",1797290628,1797290648]],"at":"710S","st":1,"vt":1797290239}]},
  {"at":1797290305,"trips":[{"id":"106950_7..N","route":"7","dir":0,"stops":[["710N",1797290350,1797290410],["709N",1797290480,1797290500],["708N",1797290570,1797290590],["707N",1797290630,1797290650]],"at":"710N","st":1,"vt":1797290273},{"id":"107150_7X..N","route":"7X","dir":0,"stops":[["707N",1797290501,1797290591],["702N",1797290801,1797290861],["701N",1797290990]],"at":"707N","st":2,"vt":1797290290},{"id":"108600_7..S","route":"7","dir":0,"stops":[["711S",1797290359,1797290379],["712S",1797290449,1797290469],["713S",1797290569,1797290589],["714S",1797290629,1797290649]],"at":"711S","st":2,"vt":1797290296}]},
  {"at":1797290336,"trips":[{"id":"106950_7..N","route":"7","dir":0,"stops":[["710N",1797290350,1797290410],["709N",1797290480,1797290500],["708N",1797290570,1797290590],["707N",1797290630,1797290650]],"at":"710N","st":1,"vt":1797290273},{"id":"107150_7X..N","route":"7X","dir":0,"stops":[["707N",1797290501,1797290591],["702N",1797290801,1797290861],["701N",1797290990]],"at":"707N","st":2,"vt":1797290330},{"id":"108600_7..S","route":"7","dir":0,"stops":[["711S",1797290359,1797290379],["712S",1797290449,1797290469],["713S",1797290569,1797290589],["714S",1797290629,1797290649]],"at":"711S","st":1,"vt":1797290315}]},
  {"at":1797290369,"trips":[{"id":"106950_7..N","route":"7","dir":0,"stops":[["709N",1797290378,1797290398],["708N",1797290468,1797290488],["707N",1797290528,1797290548],["706N",1797290618,1797290638]],"at":"709N","st":2,"vt":1797290357},{"id":"107150_7X..N","route":"7X","dir":0,"stops":[["707N",1797290501,1797290591],["702N",1797290801,1797290861],["701N",1797290990]],"at":"707N","st":2,"vt":1797290360},{"id":"108600_7..S","route":"7","dir":0,"stops":[["711S",1797290359,1797290379],["712S",1797290449,1797290469],["713S",1797290569,1797290589],["714S",1797290629,1797290649]],"at":"711S","st":1,"vt":1797290315}]},
];
it.each([8,15,30])("replays 74 St at %i fps without visible jumps", fps => {
  const tracker=new ProgressTracker(), motion=new VehicleMotion();
  let fades=0;
  for (const {id} of samples[0].trips) {
    let prev:Vehicle|undefined;
    for (let j=0;j<samples.length;j++) {
      const s=samples[j], trip=s.trips.find(t=>t.id===id)!;
      for(let t=s.at;t<(samples[j+1]?.at??s.at+5);t++) {
        const target=estimateTrain(sys,trip,t,tracker)!;
        for(let i=0;i<fps;i++) {
          const next=motion.step(prev,target,t+i/fps);
          if(next.alpha===0) fades++;
          else if(prev && metres(prev,next)*fps>22.1) throw Error("Visible overspeed "+id);
          prev=next;
        }
      }
    }
  }
  expect(fades).toBeGreaterThan(0);
});
