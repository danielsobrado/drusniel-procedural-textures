import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { answer, fault, serve } from '../scripts/mcp/protocol.mjs';

const schema = {
  type: 'object', required: ['scene'],
  properties: {
    scene: { type: 'string', enum: ['sea', 'snow'] }, turn: { type: 'number', minimum: -180, maximum: 180 }, webgl: { type: 'boolean' },
    label: { type: 'string', pattern: '^[a-z-]+$' }, crop: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 }
  }
};
const server = {
  name: 'test', version: '1.0.0', instructions: 'Be kind.',
  tools: [
    { name: 'draw', description: 'Draws.', inputSchema: schema, run: async ({ scene }: { scene: string }) => [{ type: 'text', text: `drew ${scene}` }] },
    { name: 'fail', description: 'Fails.', inputSchema: { type: 'object', properties: {} }, run: async () => { throw new Error('no paint'); } }
  ]
};
const ask = (method: string, params?: unknown) => answer({ jsonrpc: '2.0', id: 7, method, params }, server);

describe('fault', () => {
  it('lets good arguments through', () => {
    expect(fault(schema, { scene: 'sea', turn: -90, webgl: true, label: 'before', crop: [0, 0, 0.5, 0.5] })).toBeNull();
  });

  it.each([
    [{}, 'missing'], [{ scene: 'moon' }, 'one of'], [{ scene: 'sea', turn: 200 }, 'between'], [{ scene: 'sea', turn: '9' }, 'a number'],
    [{ scene: 'sea', label: '../up' }, 'match'], [{ scene: 'sea', crop: [0, 1] }, '4 numbers'], [{ scene: 'sea', colour: 1 }, 'not known'], [[], 'an object']
  ])('says what is wrong with %j', (given, words) => {
    expect(fault(schema, given)).toContain(words);
  });
});

describe('answer', () => {
  it('agrees on a protocol version it knows, and offers its newest otherwise', async () => {
    expect((await ask('initialize', { protocolVersion: '2025-03-26' }))?.result).toMatchObject({ protocolVersion: '2025-03-26', serverInfo: { name: 'test' }, capabilities: { tools: {} } });
    expect((await ask('initialize', { protocolVersion: '1999-01-01' }))?.result.protocolVersion).toBe('2025-11-25');
  });

  it('lists tools without their workings', async () => {
    const { tools } = (await ask('tools/list'))!.result;
    expect(tools.map((tool: { name: string }) => tool.name)).toEqual(['draw', 'fail']);
    expect(tools[0]).not.toHaveProperty('run');
  });

  it('runs a tool, and gives faults and failures as results', async () => {
    expect((await ask('tools/call', { name: 'draw', arguments: { scene: 'sea' } }))?.result).toEqual({ content: [{ type: 'text', text: 'drew sea' }] });
    expect((await ask('tools/call', { name: 'draw', arguments: { scene: 'moon' } }))?.result.isError).toBe(true);
    expect((await ask('tools/call', { name: 'fail' }))?.result).toEqual({ content: [{ type: 'text', text: 'no paint' }], isError: true });
  });

  it('refuses what it does not know and keeps quiet to notifications', async () => {
    expect((await ask('resources/list'))?.error.code).toBe(-32601);
    expect((await ask('tools/call', { name: 'sing' }))?.error.code).toBe(-32602);
    expect(await answer({ jsonrpc: '2.0', method: 'notifications/initialized' }, server)).toBeNull();
    expect((await answer({ id: 1 }, server))?.error.code).toBe(-32600);
  });
});

describe('serve', () => {
  it('answers line by line, survives rubbish, and ends with its input', async () => {
    const [input, output] = [new PassThrough(), new PassThrough()];
    let said = '';
    output.on('data', (chunk) => { said += String(chunk); });
    const done = serve(server, input, output);
    input.end('rubbish\n\n{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
    await done;
    await new Promise((next) => setImmediate(next));
    const lines = said.trim().split('\n').map((line) => JSON.parse(line));
    expect(lines).toEqual([{ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON.' } }, { jsonrpc: '2.0', id: 1, result: {} }]);
  });
});
