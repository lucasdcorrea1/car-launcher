// usage: node build_legacy.js <www folder>: rewrites a copy of the page so that WebViews from Android 5 on can run it.
// Scripts become ES5, and style.css also gets one copy per theme without variables.
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const www = process.argv[2];

['compat.js', 'background.js', 'turn.js', 'app.js', 'car/car.js'].forEach((name) => {
  const file = path.join(www, name);
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: name,
    compilerOptions: { target: 'ES5', module: 'None', allowJs: true, downlevelIteration: true, removeComments: true },
  });
  fs.writeFileSync(file, outputText);
});

const css = fs.readFileSync(path.join(www, 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Splits into [selector, body] pairs; the body of an @ rule keeps its inner rules.
function rules(text) {
  const found = [];
  let depth = 0;
  let from = 0;
  let open = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{' && depth++ === 0) open = i;
    if (text[i] === '}' && --depth === 0) {
      found.push([text.slice(from, open).trim(), text.slice(open + 1, i).trim()]);
      from = i + 1;
    }
  }
  return found;
}

function variables(body) {
  const values = {};
  body.replace(/(--[\w-]+):\s*([^;]+);/g, (all, name, value) => { values[name] = value; });
  return values;
}

const all = rules(css);
const shared = variables(all.find(([selector]) => selector === ':root')[1]);
const themes = {};
all.forEach(([selector, body]) => {
  const match = /^\[data-theme=(\w+)\]$/.exec(selector);
  if (match) themes[match[1]] = variables(body);
});

function resolve(body, values) {
  let text = body.replace(/--[\w-]+:\s*[^;]+;/g, '');
  while (text.includes('var(')) {
    text = text.replace(/var\((--[\w-]+)\)/g, (use, name) => {
      if (!(name in values)) throw new Error('no value for ' + name);
      return values[name];
    });
  }
  return text.trim();
}

function plain(list, theme, unit) {
  return list.map(([selector, body]) => {
    if (selector.startsWith('@font-face')) return selector + ' { ' + body + ' }';
    if (selector.startsWith('@media')) return '';
    if (selector.startsWith('@')) return selector + ' {\n' + plain(rules(body), theme, unit) + '\n}';
    const write = (target, values) => {
      const text = resolve(body, Object.assign({}, shared, { '--u': unit }, values));
      return text ? target + ' { ' + text + ' }' : '';
    };
    if (selector.startsWith('.theme-card')) {
      return Object.keys(themes).map((name) =>
        write(selector.replace(/\.theme-card/g, '.theme-card[data-theme=' + name + ']'), themes[name])).join('\n');
    }
    const values = themes[theme];
    const first = write(selector, Object.assign({ '--neon': values['--a'] }, values));
    if (!body.includes('var(--neon)')) return first;
    // Tiles on the right, and every other one on the second screen, take the second accent.
    const second = selector.split(',').map((one) => one.trim()).map((one) =>
      '.side:last-child ' + one + ', .shelf ' + one.replace('.tile', '.tile:nth-child(even)')).join(', ');
    return first + '\n' + write(second, Object.assign({}, values, { '--neon': values['--b'] }));
  }).filter(Boolean).join('\n');
}

Object.keys(themes).forEach((theme) => {
  const text = plain(all, theme, '1vh') + '\n@media (max-aspect-ratio: 16/9) {\n'
    + plain(all.filter(([selector]) => !selector.startsWith('@font-face')), theme, '.5625vw') + '\n}\n';
  fs.writeFileSync(path.join(www, 'style-' + theme + '.css'), text);
});
