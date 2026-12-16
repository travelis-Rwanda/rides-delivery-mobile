import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { proofForm } from '../src/features/driver-workspace/proof';

const require = createRequire(import.meta.url);

// Run the installed SDK's FormData patch and multipart encoder. Only the native
// filesystem bridge is replaced: Hermes/native modules cannot run in Node.
function loadModule(
  path: string,
  dependencies: Record<string, unknown> = {},
  globals: Record<string, unknown> = {},
) {
  const module = { exports: {} as Record<string, any> };
  const source = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  runInNewContext(source, {
    module,
    exports: module.exports,
    require: (name: string) => {
      assert(name in dependencies, `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    Blob,
    TextEncoder,
    Uint8Array,
    ...globals,
  });
  return module.exports;
}

function nativeUpload() {
  const sdk = require
    .resolve('expo/package.json')
    .replace(/package\.json$/, 'src/');
  const { installFormDataPatch } = loadModule(`${sdk}winter/FormData.ts`);
  class NativeFormData {
    _parts: unknown[] = [];
  }
  const FormData = installFormDataPatch(NativeFormData);
  const { convertFormDataAsync } = loadModule(
    `${sdk}winter/fetch/convertFormData.ts`,
    {
      '../../utils/blobUtils': loadModule(`${sdk}utils/blobUtils.ts`),
    },
  );
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0xff, 0x80]);
  class NativeFile {
    constructor(readonly uri: string) {}
    get exists() {
      return this.uri === 'file:///proof.png';
    }
    get size() {
      return this.exists ? bytes.length : 0;
    }
    get name() {
      return 'proof.png';
    }
    get type() {
      return 'image/png';
    }
    async bytes() {
      return bytes;
    }
  }
  const fileModule = loadModule(
    'src/features/driver-workspace/proofPhotoFile.native.ts',
    { 'expo-file-system': { File: NativeFile } },
  );
  const proof = loadModule(
    'src/features/driver-workspace/proof.ts',
    { './proofPhotoFile': fileModule },
    { FormData },
  );
  return { FormData, convertFormDataAsync, NativeFile, bytes, proof };
}

test('native delivery proof survives Expo SDK multipart encoding with its binary image bytes', async () => {
  const { FormData, convertFormDataAsync, NativeFile, bytes, proof } =
    nativeUpload();
  const asset = {
    uri: 'file:///proof.png',
    mimeType: 'image/png',
    fileSize: bytes.length,
    width: 1,
    height: 1,
  };
  // Reproduce the reported error using the previous upload representation.
  const legacy = new FormData();
  legacy.append('photo', {
    uri: asset.uri,
    type: asset.mimeType,
    name: 'proof.png',
  });
  await assert.rejects(
    convertFormDataAsync(legacy),
    /Unsupported FormDataPart implementation/,
  );

  const form = proof.proofForm(asset);
  assert(form.get('photo') instanceof NativeFile);
  const { body } = await convertFormDataAsync(form, 'proof-boundary');
  const expected = Buffer.concat([
    Buffer.from(
      '--proof-boundary\r\ncontent-disposition: form-data; name="photo"; filename="proof.png"\r\ncontent-type: image/png\r\n\r\n',
    ),
    bytes,
    Buffer.from('\r\n--proof-boundary--\r\n'),
  ]);
  assert.deepEqual(Buffer.from(body), expected);
  assert.throws(
    () => proof.proofForm({ ...asset, uri: 'file:///removed.png' }),
    /Choose it again/,
  );
});

test('web delivery proof retains binary contents, MIME type, filename, and generated multipart boundary', async () => {
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0xff]);
  const asset = {
    uri: 'blob:proof',
    file: new File([bytes], 'selected.png', { type: 'image/png' }),
    width: 1,
    height: 1,
  };
  const form = proofForm(asset);
  const request = new Request('https://example.test/deliver', {
    method: 'POST',
    body: form,
  });
  assert.match(
    request.headers.get('content-type')!,
    /^multipart\/form-data; boundary=/,
  );
  // RN's ambient FormData type omits get(), which is available in this web test.
  const receivedForm = (await request.formData()) as unknown as {
    get(name: string): File;
  };
  const received = receivedForm.get('photo');
  assert.equal(received.name, 'proof.png');
  assert.equal(received.type, 'image/png');
  assert.deepEqual(new Uint8Array(await received.arrayBuffer()), bytes);
  assert.throws(
    () =>
      proofForm({
        ...asset,
        file: undefined,
        mimeType: 'image/png',
        fileSize: bytes.length,
      }),
    /Choose it again/,
  );
});
