import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const model = process.env.MANAGE_SKILLS_MODEL ?? 'bge-small-zh-v1.5';
const base = process.env.MANAGE_SKILLS_MODEL_BASE ?? 'https://hf-mirror.com/Xenova';
const root = join('models', model);

const files = {
  'config.json': 'd4193ead3a810fd694fa8a31d7fc72fbaebc0668b603e398734bf2f6538ff42f',
  'tokenizer.json': '48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26',
  'tokenizer_config.json': 'e6f3b96db926a37d4039995fbf5ad17de158dfb8f6343d607e4dbaad18d75f5a',
  'special_tokens_map.json': 'b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3',
  'vocab.txt': '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c',
  'onnx/model_quantized.onnx': '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc',
};

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

for (const [file, expected] of Object.entries(files)) {
  const target = join(root, file);
  let buffer;
  try {
    buffer = await readFile(target);
  } catch {
    buffer = null;
  }
  if (buffer && sha256(buffer) === expected) {
    console.log(`已存在 ${file}`);
    continue;
  }
  const url = `${base}/${model}/resolve/main/${file}`;
  console.log(`下载 ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`下载失败 ${url}: HTTP ${response.status}`);
  buffer = Buffer.from(await response.arrayBuffer());
  const actual = sha256(buffer);
  if (actual !== expected) {
    throw new Error(`哈希不一致 ${file}: ${actual} != ${expected}`);
  }
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, buffer);
}

// Transformers.js 的 dtype=int8 期望 model_int8.onnx
await copyFile(join(root, 'onnx/model_quantized.onnx'), join(root, 'onnx/model_int8.onnx'));
console.log(`模型就绪：${root}`);