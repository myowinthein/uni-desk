import { randomInt } from 'node:crypto';
import { organizationNameKey } from './profile-fields';
import { DISCOVER_UNI_INTERESTS } from './workspace/discover-uni';

const sampleNames = [
  'Alex Tan', 'Amara Okafor', 'Ari Santos', 'Camila Reyes', 'Casey Patel',
  'Dara Kim', 'Eli Brooks', 'Hana Idris', 'Jamie Chen', 'Jordan Blake',
  'Kai Nguyen', 'Leila Hassan', 'Maya Silva', 'Nadia Lim', 'Noah Park',
  'Ravi Mehta', 'Riley Morgan', 'Sam Rivera', 'Sofia Costa', 'Tariq Ali',
];

const sampleOrganizationNames = [
  'Alderwake Education', 'Amberbrook Admissions', 'Birchhaven Study Advising', 'Bluefen Education',
  'Bramblemere Education', 'Brightwillow Admissions', 'Cloudbank Study Advising', 'Coppervale Education',
  'Dawnmeadow Admissions', 'Elmreach Study Advising', 'Fernspire Education', 'Foxmere Admissions',
  'Glassbrook Study Advising', 'Harborbloom Education', 'Junipercrest Admissions', 'Larkfield Study Advising',
  'Maplewake Education', 'Mosswater Admissions', 'Orchardmere Study Advising', 'Pineharbor Education',
  'Raincrest Admissions', 'Silverfen Study Advising', 'Stonewillow Education', 'Willowspan Admissions',
];

export function createDemoOrganizationName(workspaceId: string, activeNames: readonly string[]) {
  const taken = new Set(activeNames.map(organizationNameKey));
  const available = sampleOrganizationNames.filter(name => !taken.has(organizationNameKey(name)));
  if (available.length) return available[randomInt(available.length)];

  const base = `${sampleOrganizationNames[randomInt(sampleOrganizationNames.length)]} ${workspaceId.slice(0, 5)}`;
  let name = base;
  for (let number = 2; taken.has(organizationNameKey(name)); number++) name = `${base}-${number}`;
  return name;
}

export function createDemoStudent() {
  return {
    name: sampleNames[randomInt(sampleNames.length)],
    program: DISCOVER_UNI_INTERESTS[randomInt(DISCOVER_UNI_INTERESTS.length)],
  };
}
