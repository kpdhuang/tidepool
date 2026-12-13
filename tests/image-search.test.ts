import assert from 'node:assert/strict';
import { test } from 'node:test';
import { imageDimensions, parseBaiduImages, parseBingImages } from '../src/adapters/image-search.js';
import { extractImageQuery, looksLikeImageRequest } from '../src/app/image-request.js';

const html = `
<div><a class="iusc" m="{&quot;murl&quot;:&quot;http://img.example/a.jpg&quot;,&quot;turl&quot;:&quot;https://t.example/a.jpg&quot;,&quot;purl&quot;:&quot;https://site.example/page&quot;,&quot;t&quot;:&quot;结构图 A&quot;}"></a></div>
<div><a class="iusc" m="{&quot;murl&quot;:&quot;https://img.example/b.png?x=1&quot;,&quot;purl&quot;:&quot;https://site.example/b&quot;,&quot;t&quot;:&quot;结构图 B&quot;}"></a></div>
<div><a class="iusc" m="{&quot;murl&quot;:&quot;https://img.example/logo.svg&quot;,&quot;t&quot;:&quot;不该要的&quot;}"></a></div>
`;

test('Bing 图片解析：取直链、优先 https、过滤 svg', () => {
  const hits = parseBingImages(html, 2);
  assert.equal(hits.length, 2);
  assert.equal(hits[0]?.url, 'https://img.example/b.png?x=1');
  assert.equal(hits[1]?.url, 'http://img.example/a.jpg');
  assert.equal(hits[1]?.title, '结构图 A');
  assert.equal(hits[1]?.pageUrl, 'https://site.example/page');
});

test('「找张图」识别和取词', () => {
  assert.equal(looksLikeImageRequest('找一张 Darknet-53 的结构图'), true);
  assert.equal(looksLikeImageRequest('Darknet-53 结构图？'), true);
  assert.equal(looksLikeImageRequest('今天好累'), false);
  assert.equal(looksLikeImageRequest('图片里有什么'), false);
  assert.equal(extractImageQuery('找一张 Darknet-53 的结构图'), 'Darknet-53 的结构图');
  assert.equal(extractImageQuery('帮我搜一下鱼鱼的图片'), '鱼鱼的图片');
});

test('百度图搜解析：取 middle/thumb 直链，带标题和来源', () => {
  const json = JSON.stringify({
    data: [
      { middleURL: 'https://img0.baidu.com/it/u=1&fm=253', fromPageTitleEnc: 'yolov3 网络结构图 <em>解析</em>', fromURL: 'https://blog.example/post' },
      { thumbURL: 'https://img1.baidu.com/it/u=2&fm=253', fromPageTitleEnc: '猫猫表情包' },
      { middleURL: '', thumbURL: '' },
      null,
    ],
  });
  const hits = parseBaiduImages(json, 'yolov3 结构图', 2);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.url, 'https://img0.baidu.com/it/u=1&fm=253');
  assert.equal(hits[0]?.title, 'yolov3 网络结构图 解析');
  assert.equal(hits[0]?.pageUrl, 'https://blog.example/post');
});

test('百度原图优先：replaceUrl.ObjURL 比 CDN 缩略图清楚', () => {
  const json = JSON.stringify({
    data: [
      {
        middleURL: 'https://img2.baidu.com/it/u=1&fm=253&app=138&f=PNG?w=500&h=304',
        replaceUrl: [{ ObjURL: 'https://img-blog.csdnimg.cn/x.png' }],
        width: 1200,
        height: 730,
        fromPageTitleEnc: 'yolov3 网络结构图',
      },
    ],
  });
  const hits = parseBaiduImages(json, 'yolov3 结构图', 1);
  assert.equal(hits[0]?.url, 'https://img-blog.csdnimg.cn/x.png');
});

test('百度小图会被过滤，大图优先', () => {
  const json = JSON.stringify({
    data: [
      { middleURL: 'https://img2.baidu.com/it/u=small', width: 200, height: 120, fromPageTitleEnc: '结构图小' },
      { middleURL: 'https://img2.baidu.com/it/u=big', width: 1600, height: 900, fromPageTitleEnc: '结构图大' },
    ],
  });
  const hits = parseBaiduImages(json, '结构图', 2);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.url, 'https://img2.baidu.com/it/u=big');
});

test('从图片头读宽高（PNG / JPEG）', () => {
  const png = Buffer.alloc(32);
  png[0] = 0x89;
  png[1] = 0x50;
  png.writeUInt32BE(800, 16);
  png.writeUInt32BE(600, 20);
  assert.deepEqual(imageDimensions(new Uint8Array(png)), { width: 800, height: 600 });

  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80]),
    Buffer.alloc(16),
  ]);
  assert.deepEqual(imageDimensions(new Uint8Array(jpeg)), { width: 640, height: 480 });
});
