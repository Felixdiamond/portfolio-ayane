import type { ReactNode } from "react";
import type { StopId } from "@/world/stops";
import styles from "./Beat.module.css";

/**
 * One stop on the way down. The text holds still in the middle of its own
 * scroll length while the camera arrives, rests and leaves behind it.
 */
export default function Beat({
  stop,
  length = 1.7,
  place = "side",
  children,
  as: Tag = "div",
}: {
  stop: StopId;
  length?: number;
  place?: "side" | "sky" | "top";
  children?: ReactNode;
  as?: "div" | "article";
}) {
  return (
    <Tag data-stop={stop} className={styles.beat} style={{ "--length": length } as React.CSSProperties}>
      {children && (
        <div className={styles.hold} data-place={place}>
          <div className={styles.text}>{children}</div>
        </div>
      )}
    </Tag>
  );
}
