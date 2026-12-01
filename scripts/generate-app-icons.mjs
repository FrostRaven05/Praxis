import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir, readdir, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(join(root, "apps/desktop/package.json"));
const cli = require.resolve("@tauri-apps/cli/tauri.js");
const run = (args) => execFileSync(process.execPath, [cli, ...args], {
  cwd: root, stdio: "inherit", windowsHide: true,
});
const master = join(root, "apps/desktop/icon.png");
const source = "data:image/png;base64," + (await readFile(master)).toString("base64");
const work = join(root, ".scratch/phoenix-icons");
await mkdir(work, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.platform === "win32" ? { channel: "msedge" } : {}) });
try {
  const page = await browser.newPage();
  const layers = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1024;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, 1024, 1024);
    const pixels = context.getImageData(0, 0, 1024, 1024);
    const [red, green, blue] = pixels.data;
    const background = "#" + [red, green, blue].map(value => value.toString(16).padStart(2, "0")).join("");
    // White feathers have neutral color. The purple field has a strong blue-green difference.
    for (let i = 0; i < pixels.data.length; i += 4) {
      const chroma = pixels.data[i + 2] - pixels.data[i + 1];
      const opacity = Math.min(1, Math.max(0, 1 - chroma / (blue - green)));
      pixels.data[i + 3] = opacity < 0.06 ? 0 : Math.round(opacity * 255);
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255;
    }
    context.putImageData(pixels, 0, 0);
    const glyphSize = Math.round(canvas.width * 0.9);
    const inset = (canvas.width - glyphSize) / 2;
    const tile = document.createElement("canvas");
    tile.width = tile.height = canvas.width;
    const tileContext = tile.getContext("2d");
    tileContext.fillStyle = background;
    tileContext.fillRect(0, 0, tile.width, tile.height);
    tileContext.drawImage(canvas, inset, inset, glyphSize, glyphSize);
    // Keep wing and tail tips inside Android's 66 dp safe circle on a 108 dp layer.
    const adaptive = document.createElement("canvas");
    adaptive.width = adaptive.height = 1024;
    const adaptiveSize = glyphSize * 576 / canvas.width;
    const adaptiveInset = (adaptive.width - adaptiveSize) / 2;
    adaptive.getContext("2d").drawImage(canvas, adaptiveInset, adaptiveInset, adaptiveSize, adaptiveSize);
    const foreground = adaptive.toDataURL();
    canvas.width = canvas.height = 128;
    context.drawImage(tile, 0, 0, 128, 128);
    return { foreground, background, tile: tile.toDataURL(), web: canvas.toDataURL() };
  }, source);
  const tilePath = join(work, "phoenix-inset.png");
  await writeFile(tilePath, Buffer.from(layers.tile.split(",")[1], "base64"));
  await writeFile(join(work, "foreground.png"), Buffer.from(layers.foreground.split(",")[1], "base64"));
  await writeFile(join(work, "background.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="${layers.background}"/></svg>`);
  const webIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><image width="128" height="128" href="${layers.web}"/></svg>\n`;
  for (const path of ["apps/desktop/icon.svg", "apps/client/landing/mark.svg", "apps/api/src/admin-web/favicon.svg"]) {
    await writeFile(join(root, path), webIcon);
  }
  const manifest = join(work, "manifest.json");
  await writeFile(manifest, JSON.stringify({
    default: tilePath,
    bg_color: layers.background,
    android_bg: join(work, "background.svg"),
    android_fg: join(work, "foreground.png"),
    android_fg_scale: 100,
    android_monochrome: join(work, "foreground.png"),
  }, null, 2));
  const generated = join(work, "generated");
  run(["icon", manifest, "--output", generated]);
  run(["icon", tilePath, "--output", generated, "--png", "64"]);
  const desktop = join(root, "apps/desktop/src-tauri/icons");
  for (const entry of await readdir(generated, { withFileTypes: true })) {
    if (entry.isFile() && /\.(png|ico|icns)$/.test(entry.name))
      await copyFile(join(generated, entry.name), join(desktop, entry.name));
  }
  const android = join(root, "apps/mobile/android/app/src/main/res");
  for (const entry of await readdir(join(generated, "android"), { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^(mipmap-|values$)/.test(entry.name)) continue;
    const target = join(android, entry.name);
    await mkdir(target, { recursive: true });
    for (const file of await readdir(join(generated, "android", entry.name)))
      await copyFile(join(generated, "android", entry.name, file), join(target, file));
  }
  await copyFile(join(android, "mipmap-anydpi-v26/ic_launcher.xml"), join(android, "mipmap-anydpi-v26/ic_launcher_round.xml"));
  // NSIS uses uncompressed 24-bit BMPs for its fixed-size wizard artwork.
  const images = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return [
      { name: "wizard-side.bmp", width: 164, height: 314, x: 30, y: 102, size: 104, background: "#f7f5f0" },
      { name: "wizard-header.bmp", width: 150, height: 57, x: 100, y: 8, size: 40, background: "#fff" },
    ].map((spec) => {
      const canvas = document.createElement("canvas");
      canvas.width = spec.width; canvas.height = spec.height;
      const context = canvas.getContext("2d");
      context.fillStyle = spec.background;
      context.fillRect(0, 0, spec.width, spec.height);
      context.drawImage(image, spec.x, spec.y, spec.size, spec.size);
      return { ...spec, pixels: Array.from(context.getImageData(0, 0, spec.width, spec.height).data) };
    });
  }, layers.tile);
  for (const { name, width, height, pixels } of images) {
    const stride = (width * 3 + 3) & ~3;
    const bmp = Buffer.alloc(54 + stride * height);
    bmp.write("BM"); bmp.writeUInt32LE(bmp.length, 2); bmp.writeUInt32LE(54, 10);
    bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(width, 18); bmp.writeInt32LE(height, 22);
    bmp.writeUInt16LE(1, 26); bmp.writeUInt16LE(24, 28); bmp.writeUInt32LE(stride * height, 34);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const input = (y * width + x) * 4;
      const output = 54 + (height - 1 - y) * stride + x * 3;
      bmp[output] = pixels[input + 2]; bmp[output + 1] = pixels[input + 1]; bmp[output + 2] = pixels[input];
    }
    await writeFile(join(desktop, name), bmp);
  }
} finally { await browser.close(); }
console.log("Updated desktop, Android, landing and administration icon assets.");
