// -----------------------------------------------------------------------------
// The fake KinCony board over a real TCP server, for the end-to-end checks in
// a `gladys-test-*` container (see CLAUDE.md, "Tests in Docker"). Not part
// of the image: started with `node dev/fake-kincony-server.js` from the
// repository.
//
// KINCONY_PORT (4196 by default), KINCONY_FAMILY=a|h, KINCONY_RELAYS,
// KINCONY_INPUTS, KINCONY_ADC=1638,4095 (raw analog values), KINCONY_EOL=crlf
// (none by default). Every 10 s, input 1 changes, to see it in Gladys.
// -----------------------------------------------------------------------------

import net from 'node:net';
import { createFakeBoard } from '../test/helpers/fakeKincony.js';

const env = process.env;
const fake = createFakeBoard({
  family: env.KINCONY_FAMILY === 'h' ? 'h' : 'a',
  relays: Number(env.KINCONY_RELAYS ?? 8),
  inputs: Number(env.KINCONY_INPUTS ?? 8),
  adc: (env.KINCONY_ADC ?? '1638,4095').split(',').filter(Boolean).map(Number),
  eol: env.KINCONY_EOL === 'crlf' ? '\r\n' : '',
});

const server = net.createServer((socket) => {
  const peer = { deliver: (message) => socket.write(`${message}${fake.eol}`) };
  fake.sockets.add(peer);
  console.log('client connected');
  socket.on('data', (data) => {
    const command = data.toString('latin1').trim();
    const reply = fake.handle(command);
    console.log(`${command} -> ${[reply].flat().join(' | ')}`);
    for (const message of [reply].flat()) if (message !== null) peer.deliver(message);
  });
  socket.on('close', () => fake.sockets.delete(peer));
  socket.on('error', () => fake.sockets.delete(peer));
});

setInterval(() => fake.setInput(1, !fake.inputs[0]), 10_000).unref();
server.listen(Number(env.KINCONY_PORT ?? 4196), () => console.log('fake KinCony ready'));
