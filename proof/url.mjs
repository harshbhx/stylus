import {readFileSync} from 'node:fs';
const app = process.argv[2];
const read = (p) => readFileSync(`${app}/src/${p}`, 'utf8');
const usoaRaw = new Function('return ' + /usoaRaw = (\[[^\]]*\])/.exec(read('js/urls.js'))[1].replace(/\/\/ The.*/, ''))();
const url = new Function('URLS', 'return ' + /const INDEX_URL = (.+?);/.exec(read('popup/search.js'))[1])({usoaRaw});
const r = await fetch(url), text = await r.text();
console.log(url, '\nstatus', r.status, 'bytes', text.length);
if (r.status !== 200) { console.log(text.slice(0, 300)); process.exit(1); }
const n = JSON.parse(text).filter((v) => v.f === 'uso').length;
console.log('archive styles in the index:', n);
if (n < 1e5) process.exit(1);
