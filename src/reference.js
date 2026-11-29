// The command reference, built from the command table (and its syntax forms) each time it
// is asked for: no command is written here. `reference(lang)` is pure, so it is tested in
// Node; app.js only turns it into elements, again on a language switch.

import { commands, syntaxForms } from './commands.js';
import { languages, translate } from './i18n.js';

// The groups of the reference, in the order it lists them. Every command and syntax form
// in commands.js names one of them as its `group`; each has a `referenceGroup<Group>` title.
export const groups = ['movement', 'pen', 'control', 'variables', 'procedures', 'other'];

const capitalized = (word) => word[0].toUpperCase() + word.slice(1);

// The names of a command or syntax form, the UI language's first, each with its language
// and a label saying it ("Magyarul:"). Names written the same in both languages (`[ ]`)
// are given once, with no language or label.
function namesOf(item, lang) {
  const same = languages.every((other) => item.names[other].join('\n') === item.names[lang].join('\n'));
  if (same) return [{ lang: null, label: null, names: [...item.names[lang]] }];
  return [lang, ...languages.filter((other) => other !== lang)].map((own) => ({
    lang: own,
    label: translate(lang, `referenceNames${capitalized(own)}`),
    names: [...item.names[own]],
  }));
}

// One entry: `usage` is the main name and the names of its inputs, for a command that takes
// any, else null.
function entryOf(item, lang) {
  const inputs = item.inputs ?? [];
  return {
    id: item.id,
    names: namesOf(item, lang),
    usage: inputs.length > 0 ? { name: item.names[lang][0], inputs: inputs.map((input) => input.name[lang]) } : null,
    doc: item.doc[lang],
    example: item.example[lang],
  };
}

// The reference in `lang`: each group with its title and entries, the commands in table
// order, then the group's syntax forms.
export function reference(lang) {
  const items = [...commands, ...syntaxForms];
  return groups.map((group) => ({
    group,
    title: translate(lang, `referenceGroup${capitalized(group)}`),
    entries: items.filter((item) => item.group === group).map((item) => entryOf(item, lang)),
  }));
}
