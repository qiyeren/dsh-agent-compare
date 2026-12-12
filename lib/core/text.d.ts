/** First line of a candidate error when the model service kept failing; safe to show before a blind pick. */
export declare const MODEL_FAILURE = "\u6A21\u578B\u8BF7\u6C42\u51FA\u9519\uFF0C\u8FD9\u4E00\u7248\u6CA1\u6709\u5B8C\u6210\uFF0C\u4E5F\u6CA1\u6709\u6539\u52A8\u4EFB\u4F55\u6587\u4EF6\u3002";
/** Keep a prefix within the UTF-16 limit without cutting a supplementary character. */
export declare function textPrefix(text: string, limit: number): string;
