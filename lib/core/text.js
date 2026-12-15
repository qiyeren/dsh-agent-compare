export const MODEL_FAILURE = '模型请求出错，这一版没有完成，也没有改动任何文件。';
export const EMPTY_TOKEN_STOP = '已达每版 token 阈值，停止时没有文件改动。';
export const EMPTY_HOST_STOP = '宿主在这一步进行时停止了；副本里没有改动任何文件。';
export function textPrefix(text, limit) {
    const last = text.codePointAt(limit - 1) ?? 0;
    return text.slice(0, last > 0xffff ? limit - 1 : limit);
}
