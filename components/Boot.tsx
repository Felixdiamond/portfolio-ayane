import { bootData, bootScale } from "@/world/boot";
import { offset } from "@/world/route";
import { runBoot } from "./boot.inline";
import styles from "./Boot.module.css";

const script = `(${runBoot.toString()})(${JSON.stringify(bootData())},${offset.toString()},${bootScale.toString()})`;

/**
 * The loading screen: the console's own circuit, routing itself. It cannot
 * wait for React, so the code that draws it travels in the HTML.
 */
export default function Boot() {
  return (
    <>
      <div id="boot" className={styles.boot} suppressHydrationWarning>
        <canvas aria-hidden suppressHydrationWarning />
        <button type="button" suppressHydrationWarning>
          Skip
        </button>
      </div>
      <script dangerouslySetInnerHTML={{ __html: script }} />
    </>
  );
}
