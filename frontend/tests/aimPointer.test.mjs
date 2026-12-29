import assert from 'node:assert/strict';
import test from 'node:test';
import { createAimPointer } from '../src/engine/aimPointer.ts';

function setup() {
  const doc = new EventTarget();
  const canvas = { ownerDocument: doc, requestPointerLock() {} };
  function change(element) {
    doc.pointerLockElement = element;
    doc.dispatchEvent(new Event('pointerlockchange'));
  }
  doc.exitPointerLock = () => change(null);
  let lost = 0;
  const pointer = createAimPointer(canvas, () => lost++);
  return { pointer, canvas, change, lost: () => lost };
}

test('a perda da captura cancela a mira e a saída normal não cancela duas vezes', () => {
  const { pointer, canvas, change, lost } = setup();
  pointer.request();
  change(canvas);
  assert.ok(pointer.locked());
  change(null);
  assert.equal(lost(), 1);
  pointer.request();
  change(canvas);
  pointer.release();
  assert.equal(lost(), 1);
  assert.ok(!pointer.locked());
  pointer.dispose();
});

test('soltar cedo não prende o mouse e a falta de permissão mantém o arrasto disponível', async () => {
  const { pointer, canvas, change, lost } = setup();
  pointer.request();
  pointer.release();
  change(canvas);
  assert.ok(!pointer.locked());
  canvas.requestPointerLock = () => Promise.reject(new Error('denied'));
  pointer.request();
  await Promise.resolve();
  assert.ok(!pointer.locked());
  assert.equal(lost(), 0);
  pointer.dispose();
});
