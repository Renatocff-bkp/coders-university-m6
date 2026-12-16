// `XMLHttpRequest` mínimo sobre `fetch`, só para os testes: o MSW intercepta
// o `fetch`, mas não o XHR do jsdom. Cobre o que o `apiUpload` usa (envio,
// progresso no fim, status e texto da resposta).
type Handler = ((event: ProgressEvent) => void) | null;

export class FetchBackedXhr {
  readyState = 0;
  status = 0;
  responseText = '';
  timeout = 0;
  onload: Handler = null;
  onerror: Handler = null;
  ontimeout: Handler = null;
  onabort: Handler = null;
  readonly upload: { onprogress: Handler } = { onprogress: null };
  private method = 'GET';
  private url = '';
  private readonly headers = new Headers();
  private readonly controller = new AbortController();

  open(method: string, url: string) {
    this.method = method;
    this.url = new URL(url, window.location.href).toString();
    this.readyState = 1;
  }

  setRequestHeader(name: string, value: string) {
    this.headers.set(name, value);
  }

  abort() {
    this.controller.abort();
    this.onabort?.(new ProgressEvent('abort'));
  }

  send(body?: BodyInit | null) {
    void this.run(body);
  }

  private async run(body?: BodyInit | null) {
    let payload: BodyInit | undefined = body ?? undefined;
    if (body instanceof FormData) {
      // O FormData do jsdom não é o do `fetch` (undici): monta o multipart.
      const boundary = `----teste${Math.random().toString(16).slice(2)}`;
      payload = await encodeMultipart(body, boundary);
      this.headers.set(
        'Content-Type',
        `multipart/form-data; boundary=${boundary}`,
      );
    }
    await fetch(this.url, {
      method: this.method,
      headers: this.headers,
      body: payload,
      signal: this.controller.signal,
    }).then(
      async (response) => {
        this.upload.onprogress?.(
          new ProgressEvent('progress', {
            lengthComputable: true,
            loaded: 1,
            total: 1,
          }),
        );
        this.status = response.status;
        this.responseText = await response.text();
        this.readyState = 4;
        this.onload?.(new ProgressEvent('load'));
      },
      () => {
        if (!this.controller.signal.aborted) {
          this.onerror?.(new ProgressEvent('error'));
        }
      },
    );
  }
}

async function encodeMultipart(
  form: FormData,
  boundary: string,
): Promise<Blob> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  for (const [name, value] of form.entries()) {
    if (typeof value === 'string') {
      chunks.push(
        encoder.encode(
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        ),
      );
      continue;
    }
    chunks.push(
      encoder.encode(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${value.name}"\r\nContent-Type: ${value.type || 'application/octet-stream'}\r\n\r\n`,
      ),
      new Uint8Array(await value.arrayBuffer()),
      encoder.encode('\r\n'),
    );
  }
  chunks.push(encoder.encode(`--${boundary}--\r\n`));
  const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return new Blob([out]);
}
