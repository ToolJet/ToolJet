// Loads widget definition configs by importing the definition files, so the widget test gate
// reads the same keys the App Builder does, however the file is formatted or composed.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const PACKAGE = 'packages/widget-definitions';

// root holds a copy of the repository's packages/widget-definitions/src (one per side of the
// diff). The package has no "type" field, so a module hint is written next to the copy.
async function importDefinitions(root, files) {
  fs.mkdirSync(path.join(root, PACKAGE), { recursive: true });
  fs.writeFileSync(path.join(root, PACKAGE, 'package.json'), '{ "type": "module" }\n');
  const loaded = new Map();
  for (const file of files) {
    const absolute = path.join(root, file);
    if (!fs.existsSync(absolute)) {
      loaded.set(file, null);
      continue;
    }
    const exports = await import(pathToFileURL(absolute).href);
    loaded.set(
      file,
      Object.values(exports).filter(
        (value) => value && typeof value === 'object' && typeof value.component === 'string'
      )
    );
  }
  return loaded;
}

module.exports = { importDefinitions };
