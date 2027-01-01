import { useState } from "react";
import { Roots, ThreadPane, type Message } from "./ThreadPane";

export function agentDmRoute(hash: string) {
  const match = /^#\/dm\/([^/?#]+)\/([^/?#]+)$/.exec(hash);
  if (!match) return null;
  try {
    const workspace = decodeURIComponent(match[1]!);
    const peer = decodeURIComponent(match[2]!);
    if ([workspace, peer].some(value => /[\s/?#\\]/.test(value) || value === "." || value === "..")) return null;
    return { workspace, peer };
  } catch {
    return null;
  }
}

type Props = {
  workspace: string;
  peer: string;
  messages: Message[];
  send: (root: string, parent: string, text: string) => Promise<void>;
};

// The caller supplies one authenticated conversation. Never select a root outside it.
export function AgentDm(props: Props) {
  return <Conversation key={JSON.stringify([props.workspace, props.peer])} {...props} />;
}

function Conversation({ peer, messages, send }: Props) {
  const [selected, select] = useState<string | null>(null);
  const parent = messages.find(message => message.root === null && message.id === selected);
  return (
    <section aria-label={`Direct messages with ${peer}`}>
      <h1>{peer}</h1>
      <Roots messages={messages} open={select} />
      {parent && (
        <ThreadPane
          parent={parent}
          replies={messages}
          close={() => select(null)}
          send={(root, text) => send(root, root, text)}
        />
      )}
    </section>
  );
}
