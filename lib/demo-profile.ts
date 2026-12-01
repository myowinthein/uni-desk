import { randomInt } from 'node:crypto';
import { DEMO_PROGRAMS } from './demo-admissions';

const sampleNames = [
  'Alex Tan', 'Amara Okafor', 'Ari Santos', 'Camila Reyes', 'Casey Patel',
  'Dara Kim', 'Eli Brooks', 'Hana Idris', 'Jamie Chen', 'Jordan Blake',
  'Kai Nguyen', 'Leila Hassan', 'Maya Silva', 'Nadia Lim', 'Noah Park',
  'Ravi Mehta', 'Riley Morgan', 'Sam Rivera', 'Sofia Costa', 'Tariq Ali',
];
const samplePrograms = Object.values(DEMO_PROGRAMS);

export function createDemoStudent() {
  return {
    name: sampleNames[randomInt(sampleNames.length)],
    program: samplePrograms[randomInt(samplePrograms.length)],
  };
}
