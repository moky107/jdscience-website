// Shared validation for teacher-entered private assessment rosters.
export const normaliseRosterEntry=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-GB');
export const audienceMode=roster=>roster==null?'open':roster.mode;
export function parseAudience(mode,raw,group=''){
  if(mode==='open')return null;
  if(!['names','identifiers'].includes(mode))throw new Error('Choose who can take this assessment.');
  if(typeof raw!=='string'||raw.length>60000||typeof group!=='string'||group.length>120)throw new Error('Check the group name and learner list.');
  const entries=raw.split(/\r?\n/).map(x=>x.trim().replace(/\s+/g,' ')).filter(Boolean);
  if(!entries.length||entries.length>500)throw new Error('Enter between 1 and 500 learners, one per line.');
  if(entries.some(x=>x.length>120||/[\p{C}]/u.test(x)))throw new Error('Check the learner names or identifiers.');
  if(mode==='names'&&entries.some(x=>!x.includes(' ')||! /\p{L}/u.test(x)))throw new Error('Enter full names, one per line. For duplicate names, use unique student IDs.');
  if(new Set(entries.map(normaliseRosterEntry)).size!==entries.length)throw new Error('Remove duplicate entries or use unique student IDs.');
  return {mode,group:group.trim(),entries};
}
export function rosterEntry(roster,name,identifier){
  if(roster==null)return null;
  if(!['names','identifiers'].includes(roster.mode)||!Array.isArray(roster.entries))return undefined;
  const candidate=normaliseRosterEntry(roster.mode==='names'?name:identifier);
  if(!candidate)return undefined;
  return roster.entries.find(x=>normaliseRosterEntry(x)===candidate);
}
