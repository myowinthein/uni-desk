export const dashboardMessageCounts = `count(*)::int AS total,
  count(*) FILTER (WHERE role = 'guest')::int AS student,
  count(*) FILTER (WHERE role = 'ai')::int AS ai,
  count(*) FILTER (WHERE role = 'admin')::int AS staff`;

export const dashboardSourceFormat = `CASE WHEN sheets->0->'website' IS NOT NULL THEN 'website'
  WHEN lower(filename) LIKE '%.csv' THEN 'csv'
  WHEN lower(filename) ~ '\\.(xlsx|xls)$' THEN 'excel'
  WHEN lower(filename) LIKE '%.pdf' THEN 'pdf' ELSE 'other' END`;
