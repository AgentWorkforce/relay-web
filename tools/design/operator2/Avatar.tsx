// A person's face (Will, 2 Dec: "actual avatars for people"). Same size and place as the old initials badge
// (.o-initials), with a stock portrait over it – the initials stay underneath for the moment the image loads.
import { faceOf } from "./brands";
import { HARNESS_LABELS, HarnessLogo } from "../operator/WeekPanel";

export function Initials({ name }: { name: string }) {
  return (
    <span className="o-initials v2-face" aria-hidden="true" title={name}>
      {name
        .split(" ")
        .map((part) => part[0])
        .join("")}
      <img src={faceOf(name)} alt="" loading="lazy" />
    </span>
  );
}

/** A person with the harness their agent ran in as a small badge on the corner – who, and with what */
export function PersonAgent({ name, source }: { name: string; source: string }) {
  return (
    <span className="v2-who" title={`${name} · ${HARNESS_LABELS[source] ?? source}`}>
      <Initials name={name} />
      <span className="v2-who__harness">
        <HarnessLogo source={source} />
      </span>
    </span>
  );
}

/** The harnesses a set of sessions ran in, one small logo each */
export function Harnesses({ sources }: { sources: string[] }) {
  const unique = [...new Set(sources)];
  return (
    <span className="v2-harnesses" title={unique.map((x) => HARNESS_LABELS[x] ?? x).join(", ")}>
      {unique.map((x) => (
        <HarnessLogo key={x} source={x} />
      ))}
    </span>
  );
}
