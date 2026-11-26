// Renders the app icon (public/icons/icon.svg) as the PNG files the app
// manifest and phones want, and public/favicon.ico with 16 to 256 pixels in
// it (a window switcher asks for a large one: with only 16 and 32, the 32
// one was blown up, blocky). Run once after changing the icon:
//   node scripts/icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const svg = readFileSync('public/icons/icon.svg', 'utf8');
const square = svg.replace(/(<rect[^>]*) rx="\d+"/, '$1 rx="0"'); // maskable, and for iOS (which rounds the corners itself)
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' });
const page = await browser.newPage();
for (const [file, size, picture] of [['icon-192.png', 192, svg], ['icon-512.png', 512, svg], ['maskable-512.png', 512, square], ['apple-touch-icon.png', 180, square]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${picture.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`);
  await page.locator('svg').screenshot({ path: `public/icons/${file}`, omitBackground: true });
  console.log(`public/icons/${file}`);
}
// favicon.ico: each size a PNG inside it (as every browser and desktop of today reads them)
const sizes = [16, 32, 48, 64, 128, 256];
const pngs = [];
for (const size of sizes) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`);
  pngs.push(await page.locator('svg').screenshot({ omitBackground: true }));
}
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); // (reserved)
head.writeUInt16LE(1, 2); // (an icon)
head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((size, k) => {
  const entry = 6 + 16 * k;
  head.writeUInt8(size >= 256 ? 0 : size, entry); // (0: 256)
  head.writeUInt8(size >= 256 ? 0 : size, entry + 1);
  head.writeUInt16LE(1, entry + 4); // (colour planes)
  head.writeUInt16LE(32, entry + 6); // (bits a pixel)
  head.writeUInt32LE(pngs[k].length, entry + 8);
  head.writeUInt32LE(at, entry + 12);
  at += pngs[k].length;
});
writeFileSync('public/favicon.ico', Buffer.concat([head, ...pngs]));
console.log(`public/favicon.ico (${sizes.join(', ')} px)`);
await browser.close();
