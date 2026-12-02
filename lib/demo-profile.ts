import { randomInt } from 'node:crypto';
import { DEMO_PROGRAMS } from './demo-admissions';

const sampleNames = [
  'Alex Tan', 'Amara Okafor', 'Ari Santos', 'Camila Reyes', 'Casey Patel',
  'Dara Kim', 'Eli Brooks', 'Hana Idris', 'Jamie Chen', 'Jordan Blake',
  'Kai Nguyen', 'Leila Hassan', 'Maya Silva', 'Nadia Lim', 'Noah Park',
  'Ravi Mehta', 'Riley Morgan', 'Sam Rivera', 'Sofia Costa', 'Tariq Ali',
];
const samplePrograms = Object.values(DEMO_PROGRAMS);

const sampleOrganizationNames = [
  'Alderwake Education', 'Amberbrook Admissions', 'Birchhaven Study Advising', 'Bluefen Education',
  'Bramblemere Education', 'Brightwillow Admissions', 'Cloudbank Study Advising', 'Coppervale Education',
  'Dawnmeadow Admissions', 'Elmreach Study Advising', 'Fernspire Education', 'Foxmere Admissions',
  'Glassbrook Study Advising', 'Harborbloom Education', 'Junipercrest Admissions', 'Larkfield Study Advising',
  'Maplewake Education', 'Mosswater Admissions', 'Orchardmere Study Advising', 'Pineharbor Education',
  'Raincrest Admissions', 'Silverfen Study Advising', 'Stonewillow Education', 'Willowspan Admissions',
];

export function createDemoOrganizationName() {
  return sampleOrganizationNames[randomInt(sampleOrganizationNames.length)];
}

export function createDemoStudent(programs: readonly string[] = samplePrograms) {
  return {
    name: sampleNames[randomInt(sampleNames.length)],
    program: programs[randomInt(programs.length)],
  };
}
