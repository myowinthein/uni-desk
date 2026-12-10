import styles from './showcase.module.css';

export function SampleConversation() {
  return (
    <figure className={styles.example}>
      <figcaption className={styles.transcriptHeader}>
        <strong>Sample chat</strong>
        <span className="staff-status" data-mode="human">Staff joined</span>
      </figcaption>
      <div className={styles.transcript}>
        <div className={styles.question}>
          <p>How long is BSc Computer Science at the University of Bath?</p>
        </div>
        <div className={styles.answer}>
          <span>Uni Desk</span>
          <p>The Discover Uni sample lists it as a three-year, full-time course.</p>
          <div className={styles.exampleSources}>
            <span>Discover Uni sample · University of Bath</span>
          </div>
        </div>
        <div className={`${styles.answer} ${styles.advisor}`}>
          <span>Staff</span>
          <p>I can help you find the current entry requirements on Bath’s course page.</p>
        </div>
      </div>
    </figure>
  );
}
