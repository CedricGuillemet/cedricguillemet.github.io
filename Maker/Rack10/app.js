import { parseCustomizer } from 'https://cdn.jsdelivr.net/npm/openscad-customizer-web@0.3.0/dist/customizer-parser.js';
import { applyParamOverrides } from 'https://cdn.jsdelivr.net/npm/openscad-customizer-web@0.3.0/dist/scad-params.js';
import { Viewer } from 'https://cdn.jsdelivr.net/npm/openscad-customizer-web@0.3.0/dist/viewer.js';
import { offToTrianglePositions } from 'https://cdn.jsdelivr.net/npm/openscad-customizer-web@0.3.0/dist/off-utils.js';
import { downloadStl } from 'https://cdn.jsdelivr.net/npm/openscad-customizer-web@0.3.0/dist/export-stl.js';
import * as THREE from 'three';

const $ = id => document.getElementById(id);
let schema, source, provenance, modelLicense, viewer, worker, timeout, positions;
let revision = 0;
const fields = new Map();

function status(text, state = 'idle') {
  $('status').textContent = text;
  $('status').dataset.state = state;
}

function stop() {
  worker?.terminate();
  worker = null;
  clearTimeout(timeout);
  $('cancel').disabled = true;
  $('generate').disabled = false;
}

function invalidate() {
  revision++;
  positions = null;
  $('download').disabled = true;
  status(worker ? 'Parameters changed during rendering. Generate again to apply them.' : 'Parameters changed. Generate to update the preview and STL.');
}

function values() {
  const result = {};
  for (const [name, { input, param }] of fields) {
    if (typeof param.default === 'boolean') result[name] = input.checked;
    else if (param.type === 'dropdown') {
      result[name] = param.options.find(option => String(option.value) === input.value).value;
    } else result[name] = input.valueAsNumber;
  }
  return result;
}

function configuredSource() {
  return `// Geometry source: ${provenance.source}\n/*\n${modelLicense}\n*/\n`
    + applyParamOverrides(source, schema.params, values());
}

function setValues(overrides) {
  for (const [name, { input, param }] of fields) {
    const value = overrides[name] ?? param.default;
    if (typeof param.default === 'boolean') input.checked = value;
    else input.value = value;
  }
  invalidate();
}

function buildControls() {
  for (const group of schema.groups) {
    if (group.hidden || !group.params.length) continue;
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = group.name || 'Rack & primary device';
    fieldset.append(legend);
    for (const param of group.params) {
      if (param.hidden || param.name === 'front_cover') continue;
      const label = document.createElement('label');
      label.className = 'field';
      const title = document.createElement('span');
      title.textContent = param.name.replaceAll('_', ' ');
      const input = document.createElement(param.type === 'dropdown' && typeof param.default !== 'boolean' ? 'select' : 'input');
      input.id = param.name;
      input.name = param.name;
      if (typeof param.default === 'boolean') {
        input.type = 'checkbox';
        input.checked = param.default;
        label.append(input, title);
      } else {
        if (param.type === 'dropdown') {
          for (const option of param.options) {
            input.add(new Option(option.label, String(option.value)));
          }
        } else {
          input.type = 'number';
          input.required = true;
          input.step = param.step ?? 'any';
          if (param.min !== undefined) input.min = param.min;
          if (param.max !== undefined) input.max = param.max;
        }
        input.value = param.default;
        label.append(title, input);
      }
      if (param.description) {
        const hint = document.createElement('small');
        hint.textContent = param.description;
        label.append(hint);
      }
      input.addEventListener('input', invalidate);
      fields.set(param.name, { input, param });
      fieldset.append(label);
    }
    $('controls').append(fieldset);
  }
}

function generate() {
  if (!$('parameters').reportValidity()) return;
  stop();
  positions = null;
  $('download').disabled = true;
  $('log').textContent = '';
  const currentRevision = revision;
  worker = new Worker(new URL('./render-worker.js', import.meta.url), { type: 'module' });
  $('cancel').disabled = false;
  status('Rendering with OpenSCAD. First use downloads the engine; please wait...', 'busy');
  timeout = setTimeout(() => {
    stop();
    status('Rendering exceeded 3 minutes and was stopped. Try fewer copies or larger honeycomb holes.', 'error');
  }, 180000);
  worker.onerror = event => {
    stop();
    status(`Render worker failed: ${event.message}. Check your network connection and try again.`, 'error');
  };
  worker.onmessage = ({ data }) => {
    if (data.type === 'log') {
      $('log').textContent += data.text + '\n';
      return;
    }
    stop();
    if (currentRevision !== revision) {
      status('Parameters changed during rendering. Generate again; the old result was discarded.');
      return;
    }
    if (data.type === 'error') {
      status(data.message, 'error');
      return;
    }
    try {
      const mesh = offToTrianglePositions(data.off);
      if (!mesh?.length || mesh.length % 9 || !mesh.every(Number.isFinite)) {
        throw new Error('OpenSCAD returned an empty or invalid mesh. Review the render log and dimensions.');
      }
      // This rack uses Y for height and Z for depth, unlike Z-up CAD models.
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh, 3));
      geometry.computeVertexNormals();
      viewer.presentObject(new THREE.Mesh(geometry, new THREE.MeshPhongMaterial({
        color: '#93dfc5', flatShading: true, side: THREE.DoubleSide,
      })));
      viewer.camera.position.z *= -1;
      viewer.camera.position.sub(viewer.controls.target).multiplyScalar(0.7).add(viewer.controls.target);
      viewer.controls.update();
      positions = mesh;
      $('download').disabled = false;
      status(`Ready: ${(mesh.length / 9).toLocaleString()} triangles. STL matches this preview.`, 'ready');
    } catch (error) {
      status(error.message, 'error');
    }
  };
  worker.postMessage({ source: configuredSource() });
}

$('parameters').addEventListener('submit', event => { event.preventDefault(); generate(); });
$('cancel').addEventListener('click', () => { stop(); status('Rendering cancelled. Change parameters or generate again.'); });
$('download').addEventListener('click', () => {
  if (positions) downloadStl(positions, 'rack10.stl');
});
$('download-source').addEventListener('click', () => {
  if (!$('parameters').reportValidity()) return;
  const url = URL.createObjectURL(new Blob([configuredSource()], { type: 'text/plain' }));
  Object.assign(document.createElement('a'), { href: url, download: 'rack10-configured.scad' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
});
$('reset').addEventListener('click', () => { setValues({}); generate(); });
$('example').addEventListener('click', () => {
  setValues({
    rack_height: 2, component_width: 100, component_height: 28.3, case_thickness: 3,
    secondary_enabled: true, secondary_width: 60, secondary_height: 20,
    secondary_count: 2, device_separation: 0,
    primary_front_cover: true, secondary_front_cover: true,
  });
  generate();
});

try {
  const responses = await Promise.all(
    ['./10InchRackGenerator.scad', './source.json', './MODEL-LICENSE']
      .map(url => fetch(url, { cache: 'no-cache' })),
  );
  for (const response of responses) if (!response.ok) throw new Error(`Could not load model metadata: HTTP ${response.status}`);
  source = await responses[0].text();
  provenance = await responses[1].json();
  modelLicense = await responses[2].text();
  $('source-link').href = provenance.source;
  $('revision').textContent = ` / ${provenance.commit.slice(0, 12)}`;
  schema = parseCustomizer(source);
  // OpenSCAD's legacy-cover fallback defaults are expressions, not Customizer literals.
  const coverGroup = { name: 'Device front covers', hidden: false, params: [] };
  for (const [name, description] of [
    ['primary_front_cover', 'Honeycomb front cover for the primary device.'],
    ['secondary_front_cover', 'Honeycomb front cover for every copy of the secondary device.'],
  ]) {
    if (!new RegExp(`^\\s*${name}\\s*=`, 'm').test(source)) {
      throw new Error(`The model is missing the ${name} parameter.`);
    }
    let param = schema.params.find(item => item.name === name);
    if (!param) {
      param = { name, type: 'boolean', default: false, description };
      schema.params.push(param);
    }
    for (const group of schema.groups) group.params = group.params.filter(item => item.name !== name);
    coverGroup.params.push(param);
  }
  schema.groups.splice(1, 0, coverGroup);
  buildControls();
  viewer = new Viewer({ canvas: $('preview'), bedSize: 300, backgroundColor: 0x101719 });
  for (const id of ['generate', 'reset', 'example', 'download-source']) $(id).disabled = false;
  generate();
} catch (error) {
  status(`Could not initialize generator: ${error.message}. Check network access and WebGL support, then reload.`, 'error');
}
