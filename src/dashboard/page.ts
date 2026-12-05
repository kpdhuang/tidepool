import { MARKUP } from './page/markup.js';
import { SCRIPT } from './page/script.js';
import { STYLES } from './page/styles.js';

/** 仪表盘单页：CSS/JS 拆到 page/ 下，拼成一个零外部依赖的 HTML。 */
export const PAGE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tidepool · 仪表盘</title>
<style>
${STYLES}
</style>
</head>
<body>
${MARKUP}<script>
${SCRIPT}</script>
</body>
</html>
`;
