import styles from './showcase.module.css';

export function SampleConversation() {
  return (
    <figure className={styles.example}>
      <figcaption className={styles.transcriptHeader}>
        <span className="desk-mark" aria-hidden="true" />
        <div>
          <strong>Admissions desk</strong>
          <span>Illustrative conversation</span>
        </div>
      </figcaption>
      <div className={styles.transcript}>
        <div className={styles.question}>
          <span>Student</span>
          <p>What should I prepare for the September intake?</p>
        </div>
        <div className={styles.answer}>
          <span>Uni Desk · AI assistant</span>
          <p>The sample checklist calls for your latest transcript and a copy of your ID. If your results are pending, an advisor can help you check what to submit.</p>
          <p className={styles.source}>Sample source · Admissions checklist</p>
        </div>
        <div className={styles.handoff}>An admissions advisor joins</div>
        <div className={`${styles.answer} ${styles.advisor}`}>
          <span>Admissions advisor</span>
          <p>Which program are you applying for? I can check the requirements with you.</p>
        </div>
      </div>
    </figure>
  );
}
