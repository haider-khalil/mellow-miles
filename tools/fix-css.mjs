import fs from 'fs';
const css = fs.readFileSync('css/aaa-ui.css', 'utf8');
const lines = css.split('\n');
// Remove lines 1552-1751 (0-indexed 1551-1750) — the duplicate block
const kept = [...lines.slice(0, 1551), ...lines.slice(1751)];
fs.writeFileSync('css/aaa-ui.css', kept.join('\n'));
const newCss = fs.readFileSync('css/aaa-ui.css', 'utf8');
const opens = (newCss.match(/\{/g)||[]).length;
const closes = (newCss.match(/\}/g)||[]).length;
console.log('Lines:' + kept.length + ' Opens:' + opens + ' Closes:' + closes);
