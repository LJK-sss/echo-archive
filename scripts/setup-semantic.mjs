import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../public/semantic/', import.meta.url);
await mkdir(root, { recursive: true });
for (const [name, path, hash] of [
  [
    'vocab.txt',
    'vocab.txt',
    '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c',
  ],
  [
    'model.onnx',
    'onnx/model_quantized.onnx',
    '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc',
  ],
]) {
  const file = new URL(name, root);
  const valid = (data) => createHash('sha256').update(data).digest('hex') === hash;
  if (valid(await readFile(file).catch(() => ''))) continue;
  const response = await fetch(
    'https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781/' +
      path,
  );
  if (!response.ok) throw Error('下载失败 ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!valid(bytes)) throw Error('文件校验失败 ' + name);
  await writeFile(file, bytes);
}
