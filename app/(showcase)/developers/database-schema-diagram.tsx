'use client';

import { ImageViewer } from '../image-viewer';
import styles from '../showcase.module.css';

const alt = 'Uni Desk PostgreSQL diagram showing tables, columns, and foreign keys.';

export function DatabaseSchemaDiagram() {
  return <ImageViewer label="Entity relationship diagram" fullSize>
    {open => <button type="button" className={styles.walkthroughShot} aria-haspopup="dialog" aria-label="Enlarge database schema diagram"
      onClick={event => open(event.currentTarget, <img src="/database-schema.svg" alt={alt} />)}>
      <img src="/database-schema.svg" alt={alt} loading="lazy" decoding="async" />
    </button>}
  </ImageViewer>;
}
