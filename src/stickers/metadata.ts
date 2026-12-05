export interface ImageMeta {
  mime: string;
  width?: number;
  height?: number;
  bytes: number;
}

/** 从文件头读尺寸，不依赖图像库。 */
export function inspectImage(bytes: Buffer): ImageMeta {
  const meta: ImageMeta = { mime: 'application/octet-stream', bytes: bytes.length };

  // PNG
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return {
      mime: 'image/png',
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
      bytes: bytes.length,
    };
  }

  // GIF
  if (bytes.length >= 10 && bytes.subarray(0, 4).toString('ascii') === 'GIF8') {
    return {
      mime: 'image/gif',
      width: bytes.readUInt16LE(6),
      height: bytes.readUInt16LE(8),
      bytes: bytes.length,
    };
  }

  // JPEG：扫 SOF 段
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1] ?? 0;
      const length = bytes.readUInt16BE(offset + 2);
      const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (isSof) {
        return {
          mime: 'image/jpeg',
          height: bytes.readUInt16BE(offset + 5),
          width: bytes.readUInt16BE(offset + 7),
          bytes: bytes.length,
        };
      }
      offset += 2 + length;
    }
    return { mime: 'image/jpeg', bytes: bytes.length };
  }

  // WebP
  if (bytes.length >= 30 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    const chunk = bytes.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X') {
      return {
        mime: 'image/webp',
        width: bytes.readUIntLE(24, 3) + 1,
        height: bytes.readUIntLE(27, 3) + 1,
        bytes: bytes.length,
      };
    }
    if (chunk === 'VP8 ') {
      return {
        mime: 'image/webp',
        width: bytes.readUInt16LE(26) & 0x3fff,
        height: bytes.readUInt16LE(28) & 0x3fff,
        bytes: bytes.length,
      };
    }
    if (chunk === 'VP8L') {
      const bits = bytes.readUInt32LE(21);
      return {
        mime: 'image/webp',
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
        bytes: bytes.length,
      };
    }
    return { mime: 'image/webp', bytes: bytes.length };
  }

  return meta;
}
