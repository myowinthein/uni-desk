import styles from './showcase.module.css';

export function SampleConversation() {
  return (
    <figure className={styles.example}>
      <figcaption className={styles.transcriptHeader}>
        <strong>Discover Uni sample</strong>
        <span className="staff-status" data-mode="ai">AI answering</span>
      </figcaption>
      <div className={styles.transcript}>
        <div className={styles.question}>
          <p>How long is BSc Computer Science at the University of Bath?</p>
        </div>
        <div className={styles.answer}>
          <span>Uni Desk</span>
          <p>The Discover Uni sample lists it as a three-year, full-time course. Check the current course page for entry requirements.</p>
          <div className={styles.exampleSources}>
            <span>Discover Uni sample · University of Bath</span>
          </div>
        </div>
        <div className={styles.question}>
          <p>Can I talk to someone from admissions?</p>
        </div>
        <div className={styles.handoff}>
          <p><strong>Request sent.</strong> A staff member can join this chat. You can return to AI at any time.</p>
        </div>
      </div>
    </figure>
  );
}
