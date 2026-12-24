import { describe, expect, it } from 'vitest';
import { isValidUtf8, utf8Decode, utf8Encode } from '../src/index.js';

describe('UTF-8 严格解码', () => {
  it('合法 UTF-8 往返一致', () => {
    const text = '中文 skill\nemoji 😀';
    const bytes = utf8Encode(text);
    expect(isValidUtf8(bytes)).toBe(true);
    expect(utf8Decode(bytes)).toBe(text);
  });

  it('畸形 4 字节序列抛出明确错误而非 RangeError', () => {
    const bytes = Uint8Array.from([0xff, 0xfe, 0x00]);
    expect(isValidUtf8(bytes)).toBe(false);
    expect(() => utf8Decode(bytes)).toThrow('无效的 UTF-8 编码');
  });

  it('常见 GBK 字节不被静默乱码', () => {
    const gbk = Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]);
    expect(isValidUtf8(gbk)).toBe(false);
    expect(() => utf8Decode(gbk)).toThrow('无效的 UTF-8 编码');
  });
});
