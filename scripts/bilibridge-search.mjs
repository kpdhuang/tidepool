// BiliBridge 搜索桥：桥本身装在哪由环境变量决定，没装就明确报错而不是崩。
const root = process.env.DSH_PROFILE_ROOT ?? `${process.env.HOME ?? ''}/.dsh/profiles/web`;
const keyword = process.argv[2] ?? '';
const pageSize = Number(process.argv[3] ?? 5);

try {
  const { currentJar } = await import(`${root}/node_modules/dsh-bilibili-bridge/lib/bili/auth.mjs`);
  const { search } = await import(`${root}/node_modules/dsh-bilibili-bridge/lib/bili/search.mjs`);
  const { jar } = await currentJar();
  const result = await search({ keyword, pageSize: Math.min(Math.max(pageSize, 1), 10), jar });
  console.log(JSON.stringify(result));
} catch (error) {
  console.log(JSON.stringify({ error: `BiliBridge 不可用（DSH_PROFILE_ROOT=${root}）：${error?.message ?? error}` }));
  process.exit(1);
}
