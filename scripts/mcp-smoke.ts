import { connectTools } from '../apps/api/src/mcp-client.js';
const token = process.env.TWIGGY_MCP_TOKEN;
if (!token) throw new Error('Set TWIGGY_MCP_TOKEN to a token created in Preferences → Connect an MCP assistant.');
const connection = await connectTools(process.env.TWIGGY_MCP_URL || 'http://127.0.0.1:3001/mcp', token);
try {
  const { tools } = await connection.client.listTools();
  console.log(`Connected to Twiggy using the official MCP SDK; ${tools.length} typed tools.`);
  console.log(tools.map(t => `${t.name}: input schema ${!!t.inputSchema}, output schema ${!!t.outputSchema}`).join('\n'));
  const profile = await connection.call<{ city: string; diet: string }>('get_profile');
  console.log(`Authenticated profile: city=${profile.city}, diet=${profile.diet}`);
  const dishes = await connection.call<unknown[]>('search_dishes', { limit: 3 }); console.log(`${dishes.length} safe dishes returned. Read-only smoke test complete.`);
} finally { await connection.close(); }
