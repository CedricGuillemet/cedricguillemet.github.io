import { createOpenSCAD } from 'https://cdn.jsdelivr.net/npm/openscad-wasm@0.0.4/openscad.js';

self.onmessage = async ({ data: { source } }) => {
  const logs = [];
  const log = text => {
    logs.push(text);
    self.postMessage({ type: 'log', text });
  };
  try {
    const wrapper = await createOpenSCAD({ noInitialRun: true, print: log, printErr: log });
    const instance = await wrapper.getInstance();
    instance.FS.writeFile('/rack.scad', source);
    const exit = instance.callMain(['/rack.scad', '-o', '/rack.off']);
    if (exit !== 0 || logs.some(line => /ERROR:|Assertion .*failed/i.test(line))) {
      throw new Error(logs.filter(line => /ERROR:|TRACE:|WARNING:/i.test(line)).join('\n') || `OpenSCAD exited with code ${exit}.`);
    }
    const off = instance.FS.readFile('/rack.off', { encoding: 'utf8' });
    self.postMessage({ type: 'result', off });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message || String(error) });
  }
};
