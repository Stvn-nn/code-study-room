// Names and the participant list. One list is the source for both the count and the names.

// Control characters, direction overrides and invisible spacing could disguise a name.
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
const key = (name) => name.normalize('NFKC').toLocaleLowerCase('en');

export const cleanName = (name) => name.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim();

/** The name itself, or the name with the first free " (2)", " (3)" and so on. */
export function displayNameFor(name, taken) {
  const used = new Set([...taken].map(key));
  if (!used.has(key(name))) return name;
  for (let n = 2; ; n += 1) if (!used.has(key(`${name} (${n})`))) return `${name} (${n})`;
}

export function rosterView(revision, participants) {
  const listed = participants.filter((p) => p.listed).map((p) => ({
    id: p.id, name: p.name, displayName: p.displayName, isOwner: p.isOwner,
    connection: p.connections.size ? 'active' : 'reconnecting',
  }));
  return { revision, activeCount: listed.filter((p) => p.connection === 'active').length, participants: listed };
}
