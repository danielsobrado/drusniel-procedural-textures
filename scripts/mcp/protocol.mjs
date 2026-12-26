import { createInterface } from 'node:readline';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const [PARSE_ERROR, INVALID_REQUEST, NO_METHOD, INVALID_PARAMS] = [-32700, -32600, -32601, -32602];

/** What is wrong with the arguments of a call, or null. Knows as much of JSON Schema as the tools here use. */
export function fault(schema, given) {
  if (typeof given !== 'object' || given === null || Array.isArray(given)) return 'The arguments must be an object.';
  for (const name of schema.required ?? []) if (given[name] === undefined) return `"${name}" is missing.`;
  for (const [name, value] of Object.entries(given)) {
    const rule = schema.properties[name];
    if (rule === undefined) return `"${name}" is not known. There are: ${Object.keys(schema.properties).join(', ')}.`;
    const isRight = rule.type === 'array'
      ? Array.isArray(value) && value.length === rule.minItems && value.every((item) => Number.isFinite(item))
      : rule.type === 'number' ? Number.isFinite(value) : typeof value === rule.type;
    if (!isRight) return `"${name}" must be ${rule.type === 'array' ? `a list of ${rule.minItems} numbers` : `a ${rule.type}`}.`;
    if (rule.enum !== undefined && !rule.enum.includes(value)) return `"${name}" must be one of: ${rule.enum.join(', ')}.`;
    if (rule.pattern !== undefined && !new RegExp(rule.pattern, 'u').test(value)) return `"${name}" must match ${rule.pattern}.`;
    if (value < rule.minimum || value > rule.maximum) return `"${name}" must lie between ${rule.minimum} and ${rule.maximum}.`;
  }
  return null;
}

/** Answers one message of the Model Context Protocol, or returns null where none is due. */
export async function answer(message, { name, version, instructions, tools }) {
  if (typeof message !== 'object' || message === null || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return { jsonrpc: '2.0', id: message?.id ?? null, error: { code: INVALID_REQUEST, message: 'Not a JSON-RPC 2.0 request.' } };
  }
  const { id, method, params = {} } = message;
  if (id === undefined) return null;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const refuse = (code, text) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
  if (method === 'initialize') {
    return reply({
      protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
      capabilities: { tools: {} }, serverInfo: { name, version }, instructions
    });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: tools.map(({ run, ...tool }) => tool) });
  if (method !== 'tools/call') return refuse(NO_METHOD, `Unknown method: ${method}.`);
  const tool = tools.find((one) => one.name === params.name);
  if (tool === undefined) return refuse(INVALID_PARAMS, `Unknown tool: ${params.name}.`);
  const given = params.arguments ?? {};
  try {
    const wrong = fault(tool.inputSchema, given);
    if (wrong !== null) throw new Error(wrong);
    return reply({ content: await tool.run(given) });
  } catch (error) {
    // A tool that fails says so in its result, where the model can read it and try again.
    return reply({ content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true });
  }
}

/** Serves tools over standard input and output, one message a line. Returns when the other side hangs up. */
export async function serve(server, input = process.stdin, output = process.stdout) {
  const send = (message) => { if (message !== null) output.write(`${JSON.stringify(message)}\n`); };
  const busy = new Set();
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (line.trim() === '') continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: PARSE_ERROR, message: 'Not JSON.' } });
      continue;
    }
    const work = answer(message, server).then(send);
    busy.add(work);
    void work.finally(() => busy.delete(work));
  }
  await Promise.all(busy);
}
