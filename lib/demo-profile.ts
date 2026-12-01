import { randomInt } from 'node:crypto';
import { DEMO_PROGRAMS } from './demo-admissions';

const sampleNames = [
  'Alex Tan', 'Amara Okafor', 'Ari Santos', 'Camila Reyes', 'Casey Patel',
  'Dara Kim', 'Eli Brooks', 'Hana Idris', 'Jamie Chen', 'Jordan Blake',
  'Kai Nguyen', 'Leila Hassan', 'Maya Silva', 'Nadia Lim', 'Noah Park',
  'Ravi Mehta', 'Riley Morgan', 'Sam Rivera', 'Sofia Costa', 'Tariq Ali',
];
const samplePrograms = Object.values(DEMO_PROGRAMS);

const sampleSchoolNames = [
  'Alderwake College', 'Amberbrook University', 'Birchhaven Institute', 'Bluefen College',
  'Bramblemere University', 'Brightwillow College', 'Cloudbank Institute', 'Coppervale University',
  'Dawnmeadow College', 'Elmreach Institute', 'Fernspire University', 'Foxmere College',
  'Glassbrook Institute', 'Harborbloom University', 'Junipercrest College', 'Larkfield Institute',
  'Maplewake University', 'Mosswater College', 'Orchardmere Institute', 'Pineharbor University',
  'Raincrest College', 'Silverfen Institute', 'Stonewillow University', 'Willowspan College',
];

export function createDemoSchoolName() {
  return sampleSchoolNames[randomInt(sampleSchoolNames.length)];
}

export function createDemoStudent() {
  return {
    name: sampleNames[randomInt(sampleNames.length)],
    program: samplePrograms[randomInt(samplePrograms.length)],
  };
}
