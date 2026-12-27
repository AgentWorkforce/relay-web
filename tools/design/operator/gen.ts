// Which generation of the prototype opens. Since 27.12. (Florian) that's Demo – round 3 plus the five demos for the
// demo week, see ../demo.ts – and there is no switch in the page any more. The earlier rounds stay reachable by
// link only: ?gen=1 (as Khaliq reviewed it on 25 Nov, frozen), ?gen=2 (30 Nov), ?gen=3 (plus the prospect report).
export type Gen = "1" | "2" | "3" | "demo";

export function currentGen(): Gen {
  const gen = new URLSearchParams(location.search).get("gen");
  return gen === "1" || gen === "2" || gen === "3" ? gen : "demo";
}
