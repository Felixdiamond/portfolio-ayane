import { CAREER } from "@/data";
import styles from "./Terminal.module.css";
import TerminalSession from "./TerminalSession";

/**
 * Career history as a shell session. The log is ordinary server-rendered
 * HTML; it types itself out when you arrive, and then the prompt is yours.
 */
export default function Terminal() {
  return (
    <section id="terminal" className={styles.section} data-stop="shell" aria-label="Experience">
      <TerminalSession>
        <p data-row="cmd">whoami</p>
        <h2 data-row>felix, full-stack &amp; systems engineer, lagos ng</h2>
        <p data-row="cmd">journalctl --unit=career --no-pager</p>
        {CAREER.map((job) => (
          <article key={job.title} data-row className={styles.job}>
            <p className={styles.when}>{job.when}</p>
            <div>
              <h3>{job.title}</h3>
              <ul>
                {job.lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          </article>
        ))}
        <p data-row="cmd">systemctl status availability</p>
        <p data-row>
          <span className={styles.dot} aria-hidden /> open-to-work.service, active (running)
        </p>
        <p data-row="cmd">crontab -l</p>
        <p data-row>
          @weekly explain one complex thing, simply{" "}
          <a href="https://x.com/ayanesenpai_" target="_blank" rel="noreferrer">
            @ayanesenpai_
          </a>
        </p>
        <p data-row="cmd">echo $STATUS</p>
        <p data-row>still in school. still building.</p>
      </TerminalSession>
    </section>
  );
}
