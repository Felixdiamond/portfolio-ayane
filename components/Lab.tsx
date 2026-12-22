import { PARTS } from "@/data";
import Beat from "./Beat";
import { Letters, Words } from "./Type";
import { Adder, Trigger, Water } from "./LabControls";
import styles from "./Lab.module.css";

const CONTROLS = {
  deck: <Trigger part="deck">Wake the board</Trigger>,
  fan: <Trigger part="fan" toggle={["Say “fan on”", "Say “fan off”"]} />,
  plant: <Water />,
  bridge: <Trigger part="bridge">Press a button</Trigger>,
  coil: <Trigger part="coil">Fire</Trigger>,
  adder: <Adder />,
};

/** The board, flown over at dusk. Every landmark is something that got built. */
export default function Lab() {
  return (
    <section id="lab" aria-label="Hardware lab">
      <Beat stop="lab" length={2} place="top">
        <h2 className={styles.heading}>
          <Letters>The Construct</Letters>
        </h2>
        <p className={styles.lede}>
          <Words>Experimental prototypes, unfinished code, and things that spark.</Words>
        </p>
      </Beat>
      {PARTS.map((p) => (
        <Beat key={p.id} stop={p.id} length={1.6} place="sky" as="article">
          <h3 className={styles.title}>
            <Letters>{p.title}</Letters>
          </h3>
          <p className={styles.kind}>
            <Words>{`${p.kind}.`}</Words>{" "}
            <strong>
              <Words after={330}>{`${p.status}.`}</Words>
            </strong>
          </p>
          <p className={styles.text}>
            <Words after={360}>{p.text}</Words>
          </p>
          <div className={styles.controls} data-late data-needs-world>{CONTROLS[p.id]}</div>
        </Beat>
      ))}
      <Beat stop="via" length={1.4} />
    </section>
  );
}
