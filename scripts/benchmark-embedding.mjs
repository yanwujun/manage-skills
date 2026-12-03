import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { pipeline, env } from '@huggingface/transformers';

env.allowRemoteModels = false;
env.localModelPath = join(process.cwd(), 'models');

async function collect(dir, out) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await collect(full, out);
    else if (entry.name === 'SKILL.md') {
      const text = await readFile(full, 'utf8').catch(() => '');
      if (text.length > 200) out.push({ path: full, text });
    }
    if (out.length >= 60) return;
  }
}
const skills = [];
await collect(join(process.cwd(), '.claude', 'skills'), skills);
await collect(join(homedir(), '.claude', 'skills'), skills);
const picked = skills.slice(0, 50);
if (picked.length < 20) { console.log('not enough skills', picked.length); process.exit(0); }

const docs = [];
const positives = [];
const negatives = [];
for (let i = 0; i < picked.length; i++) {
  const base = docs.length;
  docs.push(picked[i].text);
  docs.push(picked[i].text.slice(0, Math.floor(picked[i].text.length * 0.7)) + '\n补充说明：保持原有流程。');
  positives.push([base, base + 1]);
  const other = docs.length;
  docs.push(picked[(i + 17) % picked.length].text);
  negatives.push([base, other]);
}

function cosine(a, b) { let d=0,na=0,nb=0; for(let i=0;i<a.length;i++){d+=a[i]*b[i];na+=a[i]*a[i];nb+=b[i]*b[i];} return d/Math.sqrt(na*nb); }

for (const model of ['bge-small-zh-v1.5', 'multilingual-e5-small']) {
  if (!existsSync(join(process.cwd(), 'models', model, 'config.json'))) { console.log(`${model}: 模型未下载，跳过`); continue; }
  const started = Date.now();
  const extractor = await pipeline('feature-extraction', model, { dtype: 'int8' });
  const out = await extractor(docs, { pooling: 'mean', normalize: true });
  const dim = out.dims[1];
  const rows = [];
  for (let i = 0; i < out.dims[0]; i++) rows.push(Array.from(out.data.slice(i * dim, (i + 1) * dim)));
  const pos = positives.map(([a,b]) => cosine(rows[a], rows[b]));
  const neg = negatives.map(([a,b]) => cosine(rows[a], rows[b]));
  const metrics = [0.85, 0.9, 0.92, 0.95].map((threshold) => {
    const recall = pos.filter(x => x >= threshold).length / pos.length;
    const fp = neg.filter(x => x >= threshold).length / neg.length;
    return `@${threshold}:R=${(recall*100).toFixed(0)}%/FP=${(fp*100).toFixed(0)}%`;
  }).join(' ');
  console.log(`${model}: dim=${dim} posAvg=${(pos.reduce((a,b)=>a+b,0)/pos.length).toFixed(3)} negAvg=${(neg.reduce((a,b)=>a+b,0)/neg.length).toFixed(3)} ${metrics} time=${((Date.now()-started)/1000).toFixed(1)}s`);
  await extractor.dispose?.();
}
