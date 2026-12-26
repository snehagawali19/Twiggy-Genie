import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ToolEvent } from '../../../packages/shared/src/schema.js';
import { AppError } from './errors.js';

export async function connectTools(url: string, token: string, emit: (event: ToolEvent) => void = () => {}) {
  const client = new Client({ name: 'twiggy-genie', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  let count = 0;
  return {
    client,
    get count() { return count; },
    async call<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      count++; const start = performance.now(); emit({ type: 'tool_start', name, args });
      const result = await client.callTool({ name, arguments: args });
      if (result.isError) {
        const text = (result.content as { type: string; text?: string }[]).find(c => c.type === 'text')?.text ?? '{}';
        let message = 'Tool failed', code = 'TOOL_ERROR';
        try { const parsed = JSON.parse(text); message = parsed.message ?? text; code = parsed.code ?? code; } catch { message = text; }
        emit({ type: 'tool_end', name, error: message, durationMs: performance.now() - start });
        throw new AppError(code, message);
      }
      const data = (result.structuredContent as { data: T }).data;
      emit({ type: 'tool_end', name, result: data, durationMs: performance.now() - start });
      return data;
    },
    close: () => client.close(),
  };
}
export type ToolConnection = Awaited<ReturnType<typeof connectTools>>;
