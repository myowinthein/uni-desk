import { expect, it } from 'vitest';
import { createDemoOrganizationName } from '@/lib/demo-profile';

it('prefers available organization names and extends the suffix if it is already taken', () => {
  const workspaceId = 'c5e10cb0-7203-4a35-aedf-629b7be20922';
  const active: string[] = [];
  const pool: string[] = [];
  for (let index = 0; index < 24; index++) {
    const name = createDemoOrganizationName(workspaceId, active);
    expect(name).not.toContain('c5e10');
    pool.push(name);
    active.push(` ${name.toUpperCase()} `);
  }
  expect(new Set(pool).size).toBe(24);
  expect(createDemoOrganizationName(workspaceId, active)).toMatch(/ c5e10$/);

  active.push(...pool.map(name => `${name.toUpperCase()} C5E10`));
  expect(createDemoOrganizationName(workspaceId, active)).toMatch(/ c5e10-2$/);

  const [released, ...remaining] = active;
  expect(createDemoOrganizationName(workspaceId, remaining).toUpperCase()).toBe(released.trim());
});
