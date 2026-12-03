import { cp, mkdir, readdir, rm, stat, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const model = process.env.MANAGE_SKILLS_MODEL ?? 'bge-small-zh-v1.5';
const source = join('models', model);
const desktopRoot = join('src', 'apps', 'desktop');
const publicModels = join(desktopRoot, 'public', 'models', model);
const publicWasm = join(desktopRoot, 'public', 'wasm');
const distModels = join('dist', 'models', model);

async function dirSize(path) {
  let total = 0;
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) total += await dirSize(full);
    else total += (await stat(full)).size;
  }
  return total;
}

if (!existsSync(join(source, 'config.json'))) {
  console.error(`缺少模型：${source}`);
  console.error('先执行：npm run model:fetch');
  process.exit(1);
}

await rm(publicModels, { recursive: true, force: true });
await mkdir(join(desktopRoot, 'public', 'models'), { recursive: true });
await cp(source, publicModels, { recursive: true });
await rm(join(publicModels, 'onnx', 'model_quantized.onnx'), { force: true });

const ortDist = join('node_modules', 'onnxruntime-web', 'dist');
if (existsSync(ortDist)) {
  await rm(publicWasm, { recursive: true, force: true });
  await mkdir(publicWasm, { recursive: true });
  for (const entry of await readdir(ortDist)) {
    if (/^ort-wasm-simd-threaded(\.jsep)?\.(wasm|mjs)$/.test(entry)) {
      await cp(join(ortDist, entry), join(publicWasm, entry));
    }
  }
}

if (existsSync('dist')) {
  await rm(distModels, { recursive: true, force: true });
  await mkdir(join('dist', 'models'), { recursive: true });
  await cp(source, distModels, { recursive: true });
    await rm(join(distModels, 'onnx', 'model_quantized.onnx'), { force: true });
}

const manifest = [];
  const walk = async (dir, prefix = '') => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(full, rel);
      else if (entry.isFile() && entry.name !== 'SHA256SUMS') {
        const hash = createHash('sha256').update(await readFile(full)).digest('hex');
        manifest.push(`${hash}  ${rel}`);
      }
    }
  };
  await walk(publicModels);
  manifest.sort();
  await writeFile(join(publicModels, 'SHA256SUMS'), `${manifest.join('\n')}\n`);

const mb = (await dirSize(publicModels)) / 1024 / 1024;
console.log(`模型 ${model} 已复制到 ${publicModels}（${mb.toFixed(1)} MB）`);
if (existsSync('dist')) console.log(`同时复制到 ${distModels}`);