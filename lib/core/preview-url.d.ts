export declare const PREVIEW_HOST: RegExp;
export declare function parsePreviewUrl(value: string, port?: number): URL;
export declare function previewRequest(value: string): {
    url: string;
    headers: {
        Host: string;
    };
};
export declare function fetchPreview(value: string, init?: Pick<RequestInit, 'headers' | 'signal'>): Promise<Response>;
