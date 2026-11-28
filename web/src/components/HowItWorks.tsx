import { Icon } from "./Icon";

/**
 * What TrustGate actually does, in four steps, each with the real thing it produces. Every value
 * here is copied from the recorded run bench/exports/opspilot-eval-1.json: the release's flag
 * changes, three of its replays, the repairs it weighed and the call the gate sent.
 */

const CHANGES = [
  { flag: "context_mode", from: "summary", to: "full_history" },
  { flag: "max_steps", from: "6", to: "12" },
  { flag: "model", from: "flagship", to: "cheap" },
  { flag: "prompt_version", from: "v1_strict", to: "v2_fast" },
  { flag: "tool_policy", from: "restricted", to: "expanded" },
];

/** Three of the run's replays: which of the five changes each applied, and how many runs failed. */
const REPLAYS = [
  { on: [0, 1, 2, 3, 4], tally: "3/3", failed: true },
  { on: [3, 4], tally: "1/1", failed: true },
  { on: [3], tally: "1/1", failed: true },
];

export function HowItWorks() {
  return (
    <section className="how" aria-labelledby="how-title">
      <header className="how-head">
        <h2 id="how-title">How it works</h2>
        <p>Shown on a recorded run, opspilot-eval-1</p>
      </header>

      <ol className="how-steps">
        <li>
          <span className="how-n">1</span>
          <h3>Read what the release changed</h3>
          <p>From Flagsmith&apos;s audit log, through a read-only gate.</p>
          <ul className="how-art how-changes">
            {CHANGES.map((c) => (
              <li key={c.flag}>
                <span>{c.flag}</span>
                <s>{c.from}</s>
                <b>{c.to}</b>
              </li>
            ))}
          </ul>
        </li>

        <li>
          <span className="how-n">2</span>
          <h3>Replay the agent in a sandbox</h3>
          <p>The real agent runs again with some of the changes applied. Code grades the database, not the agent&apos;s reply.</p>
          <div className="how-art how-replays">
            {REPLAYS.map((r, k) => (
              <div key={k} className="how-row">
                {CHANGES.map((_, i) => (
                  <span key={i} className={`pip pip-${r.on.includes(i) ? (i === 3 ? "culprit" : "cleared") : "off"}`} />
                ))}
                <span className="tally tally-FAIL">{r.tally} failed</span>
              </div>
            ))}
            <p className="how-note">5 suspects, then 2, then 1</p>
          </div>
        </li>

        <li>
          <span className="how-n">3</span>
          <h3>Propose the narrowest fix that passes</h3>
          <p>Each repair is tested on the incident and on 21 other cases before it is offered.</p>
          <ul className="how-art how-repairs">
            <li className="chosen">
              <span>One flag, one segment</span>
              <b>100% kept</b>
            </li>
            <li>
              <span>Roll back all five</span>
              <b>0% kept</b>
            </li>
          </ul>
        </li>

        <li>
          <span className="how-n">4</span>
          <h3>A person approves; the gate writes</h3>
          <p>TrustGate holds no key that can write. A separate gate sends one call through Flagsmith&apos;s MCP server, then reads back what Flagsmith serves.</p>
          <div className="how-art how-call">
            <code>create_environment_feature_version</code>
            <span>prompt_version = v1_strict</span>
            <span>segment tier0_production</span>
            <span className="how-ok">
              <Icon name="checkCircle" size={14} />
              read back from Flagsmith
            </span>
          </div>
        </li>
      </ol>
    </section>
  );
}
